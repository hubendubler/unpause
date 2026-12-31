/** A canvas in the background that is only painted again when its content has changed. */
export class CachedLayer {
  readonly context: CanvasRenderingContext2D;
  private readonly canvas = document.createElement('canvas');
  private paintedVersion: unknown = null;

  constructor() {
    this.context = this.canvas.getContext('2d', { alpha: false })!;
  }

  resize(width: number, height: number) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.paintedVersion = null;
  }

  /**
   * Copies the layer to another canvas. Calls `paint` first if `version` is not the one that was
   * painted last.
   */
  drawOn(target: CanvasRenderingContext2D, version: unknown, paint: () => void) {
    if (version !== this.paintedVersion) {
      this.paintedVersion = version;
      paint();
    }
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.drawImage(this.canvas, 0, 0);
  }
}
