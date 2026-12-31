/** The number types of the FIT protocol. */

export interface NumberType {
  /** Size in bytes. */
  size: number;
  /** The stored value that stands for "no value". */
  invalid: number;
  read(view: DataView, offset: number, littleEndian: boolean): number;
  write(view: DataView, offset: number, value: number, littleEndian: boolean): void;
}

const uint8 = (invalid: number): NumberType => ({
  size: 1,
  invalid,
  read: (view, offset) => view.getUint8(offset),
  write: (view, offset, value) => view.setUint8(offset, value),
});

const uint16 = (invalid: number): NumberType => ({
  size: 2,
  invalid,
  read: (view, offset, littleEndian) => view.getUint16(offset, littleEndian),
  write: (view, offset, value, littleEndian) => view.setUint16(offset, value, littleEndian),
});

const uint32 = (invalid: number): NumberType => ({
  size: 4,
  invalid,
  read: (view, offset, littleEndian) => view.getUint32(offset, littleEndian),
  write: (view, offset, value, littleEndian) => view.setUint32(offset, value, littleEndian),
});

const sint8: NumberType = {
  size: 1,
  invalid: 0x7f,
  read: (view, offset) => view.getInt8(offset),
  write: (view, offset, value) => view.setInt8(offset, value),
};

const sint16: NumberType = {
  size: 2,
  invalid: 0x7fff,
  read: (view, offset, littleEndian) => view.getInt16(offset, littleEndian),
  write: (view, offset, value, littleEndian) => view.setInt16(offset, value, littleEndian),
};

const sint32: NumberType = {
  size: 4,
  invalid: 0x7fffffff,
  read: (view, offset, littleEndian) => view.getInt32(offset, littleEndian),
  write: (view, offset, value, littleEndian) => view.setInt32(offset, value, littleEndian),
};

/** The codes that definition messages use for the types. */
export const TypeCode = {
  enum: 0x00,
  sint8: 0x01,
  uint8: 0x02,
  uint8z: 0x0a,
  byte: 0x0d,
  sint16: 0x83,
  uint16: 0x84,
  sint32: 0x85,
  uint32: 0x86,
  uint16z: 0x8b,
  uint32z: 0x8c,
} as const;

const NUMBER_TYPES = new Map<number, NumberType>([
  [TypeCode.enum, uint8(0xff)],
  [TypeCode.sint8, sint8],
  [TypeCode.uint8, uint8(0xff)],
  [TypeCode.uint8z, uint8(0)],
  [TypeCode.byte, uint8(0xff)],
  [TypeCode.sint16, sint16],
  [TypeCode.uint16, uint16(0xffff)],
  [TypeCode.sint32, sint32],
  [TypeCode.uint32, uint32(0xffffffff)],
  [TypeCode.uint16z, uint16(0)],
  [TypeCode.uint32z, uint32(0)],
]);

/** Returns undefined for texts and for number types that this app does not need, such as floats. */
export const numberType = (code: number): NumberType | undefined => NUMBER_TYPES.get(code);
