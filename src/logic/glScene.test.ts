import { describe, it, expect } from 'vitest';
import { GLScene, curvePoints, BOX_FLOATS, STROKE_FLOATS, BACKDROP, BOXES, STROKES, SPRITES, FADE } from './glScene';
import type { TextStyle } from './highwayPaint';

const scene = () => new GLScene().begin(200, 100, 2);

describe('GLScene', () => {
  it('draws in call order, one batch per run of a kind', () => {
    const s = scene();
    s.backdrop();
    s.line(0, 10, 100, 1, 'rgba(255,255,255,0.12)');
    s.line(0, 20, 100, 1, 'rgba(255,255,255,0.12)');
    s.dot(5, 5, 4, 'rgba(255,0,0,0.3)', 2, '#f00');
    s.fillRect(1, 0, 3, 100, '#fff');
    s.fade(100);
    s.text('GREAT!', 50, 50, { font: 'bold 13px sans-serif', align: 'center', baseline: 'middle', fill: '#fff' });
    expect(s.take().scene.batches).toEqual([[BACKDROP, 0, 1], [BOXES, 0, 2], [STROKES, 0, 1], [BOXES, 2, 1], [FADE, 0, 1], [SPRITES, 0, 1]]);
  });

  it('draws a group as all its boxes, then all its pictures', () => {
    const s = scene();
    s.group(() => {
      s.noteRect(0, 0, 20, 8, 4, '#b8860b', 'rgba(255,215,0,0.2)', 0.3, false);
      s.star(10, 4, 'rgba(255,255,255,0.4)');
      s.noteRect(30, 0, 20, 8, 4, '#b8860b', 'rgba(255,215,0,0.2)', 0.3, false);
      s.star(40, 4, 'rgba(255,255,255,0.4)');
    });
    s.fillRect(0, 0, 1, 1, '#fff');
    // what comes after the group is drawn after its pictures
    expect(s.take().scene.batches).toEqual([[BOXES, 0, 2], [SPRITES, 0, 2], [BOXES, 2, 1]]);
  });

  it('folds the alpha into premultiplied colours, edges rap notes in white dashes and fades freestyle ones', () => {
    const s = scene();
    s.noteRect(0, 0, 20, 8, 10, '#ffffff', 'rgba(0,0,0,1)', 0.5, null);
    s.noteRect(0, 0, 20, 8, 4, '#ff0000', 'rgba(0,0,0,1)', 0.5, 'rap');
    s.noteRect(0, 0, 20, 8, 4, '#ffffff', 'rgba(0,0,0,1)', 0.5, 'free');
    const { boxes } = s.take().scene;
    expect(Array.from(boxes.subarray(4, 8))).toEqual([4, 1, 0, 0]); // radius capped at h / 2
    expect(Array.from(boxes.subarray(8, 12))).toEqual([0.5, 0.5, 0.5, 0.5]);
    const rap = boxes.subarray(BOX_FLOATS, 2 * BOX_FLOATS);
    expect(rap[5]).toBe(1.5); // a wider edge
    expect(rap[6]).toBe(1); // dashed
    expect(rap[8]).toBeCloseTo(0.375, 5); // filled, at 0.75 of the alpha
    expect(rap[9]).toBe(0);
    expect(rap[11]).toBeCloseTo(0.375, 5);
    expect(rap[12]).toBeCloseTo(0.45, 2); // a white edge at 0.9, times the alpha
    expect(rap[12]).toBeCloseTo(rap[15], 5);
    const free = boxes.subarray(2 * BOX_FLOATS, 3 * BOX_FLOATS);
    expect(free[5]).toBe(0); // no edge
    expect(free[6]).toBe(0); // not dashed
    expect(free[11]).toBeCloseTo(0.3, 5); // the fill at 0.6 of the alpha
    expect(Array.from(free.subarray(12, 16))).toEqual([0, 0, 0, 0]);
  });

  it('gives a line one segment per pair of points along its curve, sharing the points', () => {
    const s = scene();
    s.pitchLine([{ x: 0, y: 10 }, { x: 2, y: 10 }, { x: 4, y: 30 }], 1, [10, 5, 2], ['rgba(0,0,0,0.3)', '#f00', '#fff']);
    const { strokes, nStrokes, verts, nVerts } = s.take().scene;
    const points = nVerts / 2;
    expect(nStrokes / STROKE_FLOATS).toBe(points - 1);
    expect(verts[0]).toBe(1); // shifted by dx
    for (let k = 0; k < points - 1; k++) {
      const o = k * STROKE_FLOATS;
      expect([strokes[o], strokes[o + 1], strokes[o + 2]]).toEqual([k, 0, points - 1]);
      expect([strokes[o + 4], strokes[o + 5], strokes[o + 6]]).toEqual([5, 2.5, 1]); // radii
    }
    expect([verts[nVerts - 2], verts[nVerts - 1]]).toEqual([5, 30]);
  });

  it('draws an arc as a line through points on the circle, marked as an arc', () => {
    const s = scene();
    s.arc(50, 50, 10, -Math.PI / 2, Math.PI, [6, 3, 1], ['rgba(255,0,0,0.3)', '#f00', '#fff']);
    const { strokes, nStrokes, verts, nVerts } = s.take().scene;
    const points = nVerts / 2;
    expect(nStrokes / STROKE_FLOATS).toBe(points - 1);
    for (let k = 0; k < points; k++) expect(Math.hypot(verts[2 * k] - 50, verts[2 * k + 1] - 50)).toBeCloseTo(10, 4);
    expect([verts[0], verts[1]].map((v) => +v.toFixed(4))).toEqual([50, 40]); // from 12 o'clock
    expect([verts[nVerts - 2], verts[nVerts - 1]].map((v) => +v.toFixed(4))).toEqual([40, 50]); // clockwise to 9 o'clock
    expect(strokes[7]).toBe(1); // the renderer asks the segments round the ring
    expect([strokes[4], strokes[5], strokes[6]]).toEqual([3, 1.5, 0.5]);
    // a single band: the others left empty
    const t = scene();
    t.arc(50, 50, 10, 0, 2 * Math.PI, [3], ['#fff']);
    const one = t.take().scene.strokes;
    expect([one[4], one[5], one[6]]).toEqual([1.5, 0, 0]);
  });

  it('marks what is drawn between beginClip and endClip', () => {
    const s = scene();
    s.beginClip(50, 49);
    s.fillRect(0, 0, 1, 1, '#fff');
    s.endClip();
    s.fillRect(0, 0, 1, 1, '#fff');
    const { boxes, clipX } = s.take().scene;
    expect(clipX).toBe(50);
    expect([boxes[7], boxes[BOX_FLOATS + 7]]).toEqual([1, 0]);
  });

  it('sends a text style once per frame however often it is drawn', () => {
    const s = scene();
    const style: TextStyle = { font: '6px sans-serif', align: 'center', baseline: 'middle', fill: '#fff' };
    s.text('★', 1, 1, style);
    s.text('★', 2, 2, style);
    s.text('★', 3, 3, { ...style, fill: '#000' });
    expect(s.take().scene.defs.length).toBe(2);
  });

  it('draws a stretched text as a sprite of its own, and an unstretched one as before', () => {
    const s = scene();
    const style: TextStyle = { font: 'bold 15px sans-serif', align: 'left', baseline: 'bottom', fill: '#fff' };
    s.text('la', 1, 1, style);
    s.text('la', 2, 2, { ...style, stretch: 1 });
    s.text('la', 3, 3, { ...style, stretch: 1.28 });
    const { defs } = s.take().scene;
    expect(defs.map((d) => ('stretch' in d ? d.stretch : null))).toEqual([1, 1.28]);
  });
});

describe('curvePoints', () => {
  it('ends on the end point, with more points for a bigger step', () => {
    const flat: number[] = [];
    curvePoints(0, 0, 2, 0, flat);
    expect(flat).toEqual([2, 0]);
    const step: number[] = [];
    curvePoints(0, 0, 4, 24, step);
    expect(step.length / 2).toBe(8);
    expect(step.slice(-2)).toEqual([4, 24]);
    // the cubic's tangents are flat at both ends: the first point barely rises
    expect(step[1]).toBeLessThan(2);
  });
});
