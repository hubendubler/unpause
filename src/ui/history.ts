import { batch, computed, type ReadonlySignal, type Signal, signal } from '@preact/signals';

const MAX_STEPS = 200;

/**
 * Undo and redo for a signal. Its values must never be changed in place, only replaced.
 * Then it is enough to keep the old values.
 */
export class History<T> {
  readonly canUndo: ReadonlySignal<boolean>;
  readonly canRedo: ReadonlySignal<boolean>;
  private readonly undoStack = signal<T[]>([]);
  private readonly redoStack = signal<T[]>([]);

  constructor(private readonly current: Signal<T>) {
    this.canUndo = computed(() => this.undoStack.value.length > 0);
    this.canRedo = computed(() => this.redoStack.value.length > 0);
  }

  /** Sets a new value. `undo` goes back to `previous`. */
  commit(next: T, previous = this.current.value) {
    batch(() => {
      this.undoStack.value = [...this.undoStack.value, previous].slice(-MAX_STEPS);
      this.redoStack.value = [];
      this.current.value = next;
    });
  }

  undo() {
    if (!this.canUndo.value) return;
    batch(() => {
      this.redoStack.value = [...this.redoStack.value, this.current.value];
      this.current.value = this.undoStack.value.at(-1)!;
      this.undoStack.value = this.undoStack.value.slice(0, -1);
    });
  }

  redo() {
    if (!this.canRedo.value) return;
    batch(() => {
      this.undoStack.value = [...this.undoStack.value, this.current.value];
      this.current.value = this.redoStack.value.at(-1)!;
      this.redoStack.value = this.redoStack.value.slice(0, -1);
    });
  }

  clear() {
    batch(() => {
      this.undoStack.value = [];
      this.redoStack.value = [];
    });
  }
}
