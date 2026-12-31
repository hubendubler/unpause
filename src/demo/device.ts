/**
 * A simulated Wahoo ELEMNT. Like the real one, it keeps writing samples while the timer is stopped.
 */

import { MessageType } from '../core/fit-file';
import { developerField, field, FitEncoder, textField } from './fit-encoder';

/** What the sensors measure in a second. */
export interface Measurement {
  /** In m/s. */
  speed: number;
  /** In watts. */
  power: number;
  cadence: number;
  heartRate: number;
  /** In metres. */
  altitude: number;
  /** Rise per metre. */
  slope: number;
  /** In metres from the centre of the route, x to the east and y to the north. */
  position: { x: number; y: number };
}

/**
 * The route lies in the open sea, so that nobody mistakes it for a real one. 10° north, 35° west.
 */
const CENTRE = { latitude: 119304647, longitude: -417566264 };
const METRES_PER_DEGREE = 111195;
const SEMICIRCLES_PER_DEGREE = 2 ** 31 / 180;

const HEART_RATE_ZONES = [125, 138, 152, 165, 254];
const POWER_ZONES = [112, 152, 182, 212, 242, 65534];

const TIMER = 0;
const EventType = { start: 0, stop: 1, stopAll: 4 } as const;
/** Who has stopped or started the timer. */
const Trigger = { rider: 0, device: 1 } as const;

const FILE_ID = {
  created: field(4, 'uint32'),
  fileType: field(0, 'enum'),
  manufacturer: field(1, 'uint16'),
  product: field(2, 'uint16'),
};
const FIELD_DESCRIPTION = {
  developer: field(0, 'uint8'),
  number: field(1, 'uint8'),
  type: field(2, 'uint8'),
  name: textField(3, 10),
  unit: textField(8, 2),
};
const EVENT = {
  timestamp: field(253, 'uint32'),
  event: field(0, 'enum'),
  eventType: field(1, 'enum'),
  trigger: field(3, 'uint32'),
};
const DEVICE_INFO = {
  name: textField(27, 12),
  index: field(0, 'uint8'),
  manufacturer: field(2, 'uint16'),
  timestamp: field(253, 'uint32'),
};
const HEART_RATE_ZONE = { index: field(254, 'uint16'), top: field(1, 'uint8') };
const POWER_ZONE = { index: field(254, 'uint16'), top: field(1, 'uint16') };
const RECORD = {
  timestamp: field(253, 'uint32'),
  latitude: field(0, 'sint32'),
  longitude: field(1, 'sint32'),
  gpsAccuracy: field(31, 'uint8'),
  altitude: field(2, 'uint16'),
  grade: field(9, 'sint16'),
  distance: field(5, 'uint32'),
  heartRate: field(3, 'uint8'),
  calories: field(33, 'uint16'),
  cadence: field(4, 'uint8'),
  speed: field(6, 'uint16'),
  power: field(7, 'uint16'),
  temperature: field(13, 'sint8'),
  ascent: developerField(12, 0, 'uint16'),
  descent: developerField(0, 4, 'uint16'),
};
/** The first fields of laps and sessions are the same. */
const SUMMARY = {
  event: field(0, 'enum'),
  eventType: field(1, 'enum'),
  timestamp: field(253, 'uint32'),
  startTime: field(2, 'uint32'),
  elapsed: field(7, 'uint32'),
  timer: field(8, 'uint32'),
  distance: field(9, 'uint32'),
  calories: field(11, 'uint16'),
};
const LAP = {
  ...SUMMARY,
  averageSpeed: field(13, 'uint16'),
  maxSpeed: field(14, 'uint16'),
  averageHeartRate: field(15, 'uint8'),
  maxHeartRate: field(16, 'uint8'),
  averagePower: field(19, 'uint16'),
  maxPower: field(20, 'uint16'),
  ascent: field(21, 'uint16'),
  descent: field(22, 'uint16'),
  work: field(41, 'uint32'),
  heartRateZones: field(57, 'uint32', HEART_RATE_ZONES.length),
  powerZones: field(60, 'uint32', POWER_ZONES.length),
};
const SESSION = {
  ...SUMMARY,
  averageSpeed: field(14, 'uint16'),
  maxSpeed: field(15, 'uint16'),
  averageHeartRate: field(16, 'uint8'),
  maxHeartRate: field(17, 'uint8'),
  averagePower: field(20, 'uint16'),
  maxPower: field(21, 'uint16'),
  ascent: field(22, 'uint16'),
  descent: field(23, 'uint16'),
  work: field(48, 'uint32'),
  heartRateZones: field(65, 'uint32', HEART_RATE_ZONES.length),
  powerZones: field(68, 'uint32', POWER_ZONES.length),
};
const ACTIVITY = {
  timestamp: field(253, 'uint32'),
  localTimestamp: field(5, 'uint32'),
  sessions: field(1, 'uint16'),
  type: field(2, 'enum'),
  event: field(3, 'enum'),
  eventType: field(4, 'enum'),
  timer: field(0, 'uint32'),
};

export class Device {
  isPaused = false;
  private readonly encoder = new FitEncoder();
  private lastPause = 0;

  // These only grow while the timer is running.
  private timer = 0;
  private centimetres = 0;
  private joules = 0;
  private ascent = 0;
  private descent = 0;
  private heartRateSum = 0;
  private maxSpeed = 0;
  private maxPower = 0;
  private maxHeartRate = 0;
  /** Milliseconds in every zone. */
  private readonly heartRateZones = HEART_RATE_ZONES.map(() => 0);
  private readonly powerZones = POWER_ZONES.map(() => 0);

  /** `startTime` is in FIT seconds. `referenceAltitude` changes with every metre of climbing. */
  constructor(
    private readonly startTime: number,
    private referenceAltitude: number,
  ) {
    this.writeBeginning();
  }

  pause(second: number, isManual: boolean) {
    this.isPaused = true;
    this.lastPause = second;
    this.writeEvent(second, EventType.stop, isManual ? Trigger.rider : Trigger.device);
  }

  resume(second: number, isManual: boolean) {
    this.isPaused = false;
    this.writeEvent(second, EventType.start, isManual ? Trigger.rider : Trigger.device);
  }

  record(second: number, measurement: Measurement) {
    const { altitude, slope, position, cadence } = measurement;
    const power = Math.round(measurement.power);
    const speed = Math.round(measurement.speed * 1000);
    const heartRate = Math.round(measurement.heartRate);
    if (!this.isPaused) {
      this.timer++;
      this.centimetres += measurement.speed * 100;
      this.joules += power;
      this.countClimbing(altitude);
      this.heartRateSum += heartRate;
      this.maxPower = Math.max(this.maxPower, power);
      this.maxSpeed = Math.max(this.maxSpeed, speed);
      this.maxHeartRate = Math.max(this.maxHeartRate, heartRate);
      this.heartRateZones[HEART_RATE_ZONES.findIndex(top => heartRate <= top)] += 1000;
      this.powerZones[POWER_ZONES.findIndex(top => power <= top)] += 1000;
    }
    this.encoder.write(this.isPaused ? MessageType.pausedRecord : MessageType.record, RECORD, {
      timestamp: this.startTime + second,
      latitude: toSemicircles(position.y) + CENTRE.latitude,
      longitude: toSemicircles(position.x) + CENTRE.longitude,
      gpsAccuracy: 5,
      altitude: Math.round((altitude + 500) * 5),
      grade: Math.round(slope * 10000),
      distance: Math.round(this.centimetres),
      heartRate,
      calories: this.calories,
      cadence,
      speed,
      power,
      temperature: 18,
      ascent: Math.round(this.ascent),
      descent: Math.round(this.descent),
    });
  }

  /** Ends the ride and returns the file. A ride that is still paused ends where the pause began. */
  finish(second: number, utcOffset: number): Uint8Array {
    const end = this.isPaused ? this.lastPause : second;
    if (!this.isPaused) this.writeEvent(second, EventType.stop, Trigger.device);
    this.encoder.write(MessageType.lap, LAP, { ...this.summarize(end), event: 9 });
    this.writeEvent(end, EventType.stopAll, Trigger.rider);
    this.encoder.write(MessageType.session, SESSION, { ...this.summarize(end), event: 8 });
    this.encoder.write(MessageType.activity, ACTIVITY, {
      timestamp: this.startTime + end,
      localTimestamp: this.startTime + end + utcOffset,
      sessions: 1,
      type: 0,
      event: 26,
      eventType: EventType.stop,
      timer: end * 1000,
    });
    return this.encoder.finish();
  }

  private get calories(): number {
    return Math.round(this.joules / 985);
  }

  /** Climbing only counts once it adds up to a metre. */
  private countClimbing(altitude: number) {
    const climbed = altitude - this.referenceAltitude;
    if (Math.abs(climbed) < 1) return;
    if (climbed > 0) this.ascent += climbed;
    else this.descent -= climbed;
    this.referenceAltitude = altitude;
  }

  private summarize(end: number) {
    const timer = Math.max(1, this.timer);
    const distance = Math.round(this.centimetres);
    return {
      eventType: EventType.stop,
      timestamp: this.startTime + end,
      startTime: this.startTime,
      elapsed: end * 1000,
      timer: this.timer * 1000,
      distance,
      calories: this.calories,
      averageSpeed: Math.round((distance * 10) / timer),
      maxSpeed: this.maxSpeed,
      averageHeartRate: Math.round(this.heartRateSum / timer),
      maxHeartRate: this.maxHeartRate,
      averagePower: Math.round(this.joules / timer),
      maxPower: this.maxPower,
      ascent: Math.round(this.ascent),
      descent: Math.round(this.descent),
      work: this.joules,
      heartRateZones: this.heartRateZones,
      powerZones: this.powerZones,
    };
  }

  private writeBeginning() {
    const { encoder, startTime } = this;
    const manufacturer = 32; // Wahoo Fitness
    encoder.write(MessageType.fileId, FILE_ID, {
      created: startTime,
      fileType: 4,
      manufacturer,
      product: 43,
    });
    for (const [name, { developer, number, type }] of [
      ['ascent', RECORD.ascent],
      ['descent', RECORD.descent],
    ] as const) {
      const description = { developer: developer!, number, type, name, unit: 'm' };
      encoder.write(MessageType.fieldDescription, FIELD_DESCRIPTION, description);
    }
    this.writeEvent(0, EventType.start, Trigger.rider);
    encoder.write(MessageType.deviceInfo, DEVICE_INFO, {
      name: 'ELEMNT BOLT',
      index: 0,
      manufacturer,
      timestamp: startTime,
    });
    HEART_RATE_ZONES.forEach((top, index) =>
      encoder.write(MessageType.heartRateZone, HEART_RATE_ZONE, { index, top }),
    );
    POWER_ZONES.forEach((top, index) =>
      encoder.write(MessageType.powerZone, POWER_ZONE, { index, top }),
    );
  }

  private writeEvent(second: number, eventType: number, trigger: number) {
    const timestamp = this.startTime + second;
    this.encoder.write(MessageType.event, EVENT, { timestamp, event: TIMER, eventType, trigger });
  }
}

const toSemicircles = (metres: number) =>
  Math.round((metres / METRES_PER_DEGREE) * SEMICIRCLES_PER_DEGREE);
