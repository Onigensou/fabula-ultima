// Tests for token-mesh-afterlife.js: a token deleted while an animation still
// holds it keeps a readable, invisible mesh. No game required.
// Run: node <this file>
import { readMeshLook, needsStandIn, giveStandIn } from "./token-mesh-afterlife.js";

let fail = 0, count = 0;
const check = (name, ok, detail = "") => { count++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) fail++; };

// A tiny PIXI stand-in: width/height drive scale like PIXI's Sprite.
class Sprite {
  constructor(texture) { this.texture = texture; this.transform = {}; this.scale = { x: 1, y: 1 }; this.anchor = { set() {} }; this.position = { set: (x, y) => { this.x = x; this.y = y; } }; this.destroyed = false; }
  get width() { return Math.abs(this.scale.x) * this.texture.orig.width; }
  set width(v) { this.scale.x = (Math.sign(this.scale.x) || 1) * v / this.texture.orig.width; }
  get height() { return Math.abs(this.scale.y) * this.texture.orig.height; }
  set height(v) { this.scale.y = (Math.sign(this.scale.y) || 1) * v / this.texture.orig.height; }
}
const EMPTY = { orig: { width: 1, height: 1 } };
const PIXI = { Sprite, Texture: { EMPTY } };

// a live, mirrored mesh 220 x 180
const mesh = new Sprite({ orig: { width: 110, height: 90 } });
mesh.scale = { x: -2, y: 2 }; mesh.angle = 0; mesh.x = 500; mesh.y = 300;
const token = { mesh, destroyed: false, w: 220, h: 180, center: { x: 500, y: 300 } };

const look = readMeshLook(token);
check("look read from the live mesh", look && look.w === 220 && look.h === 180 && look.sx === -1 && look.sy === 1, JSON.stringify(look));
check("a live token needs no stand-in", needsStandIn(token) === false);
check("a live token is never swapped", giveStandIn(token, look, PIXI) === false && token.mesh === mesh);

// Foundry destroys the placeable and its mesh (transform null, as PIXI does)
token.destroyed = true; mesh.destroyed = true; mesh.transform = null;
check("a destroyed token with a dead mesh needs one", needsStandIn(token) === true);
check("swapped", giveStandIn(token, look, PIXI) === true);
const s = token.mesh;
check("stand-in is not the dead mesh", s !== mesh && s.fuMeshStandIn === true);
check("stand-in keeps the size", Math.abs(s.width - 220) < 1e-9 && Math.abs(s.height - 180) < 1e-9, `${s.width} x ${s.height}`);
check("stand-in keeps the mirror", Math.sign(s.scale.x) === -1 && Math.sign(s.scale.y) === 1);
check("stand-in draws nothing", s.texture === EMPTY && s.visible === false && s.renderable === false && s.alpha === 0);
check("a second swap does nothing", giveStandIn(token, look, PIXI) === false && token.mesh === s);

// no look captured (mesh already gone at the hook): falls back to the token size
const t2 = { mesh: { destroyed: true, transform: null }, destroyed: true, w: 100, h: 140, center: { x: 1, y: 2 } };
check("no look: token size", giveStandIn(t2, null, PIXI) === true && Math.abs(t2.mesh.width - 100) < 1e-9 && Math.abs(t2.mesh.height - 140) < 1e-9);
// a destroyed token without any mesh
const t3 = { mesh: null, destroyed: true, w: 50, h: 50, center: { x: 0, y: 0 } };
check("no mesh at all: swapped", giveStandIn(t3, null, PIXI) === true && t3.mesh.fuMeshStandIn === true);

console.log(fail ? `\n${fail} of ${count} failed` : `\nall ${count} passed`);
process.exit(fail ? 1 : 0);
