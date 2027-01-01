import { CachedLayer } from '../../src/ui/layer';
import { Pen } from './pen';

/** The background of a drawing. It is only painted again when it has changed. */
export class Backdrop {
  private readonly layer = new CachedLayer();
  private size = '';

  /** Copies the background to the drawing. Calls `paint` first if the version is a new one. */
  drawOn(pen: Pen, version: string, paint: (pen: Pen) => void) {
    const { context: target, colours, variant } = pen;
    const { width, height } = target.canvas;
    const transform = target.getTransform();
    const size = `${width} ${height}`;
    if (size !== this.size) {
      this.size = size;
      this.layer.resize(width, height);
    }
    this.layer.drawOn(target, `${colours.page} ${version}`, () => {
      const { context } = this.layer;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = colours.page;
      context.fillRect(0, 0, width, height);
      context.setTransform(transform);
      const ownPen = new Pen(context, colours);
      ownPen.variant = variant;
      paint(ownPen);
    });
    target.setTransform(transform);
  }
}
