import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Procedural model of a simple light-wood chair: a slightly tapered seat,
 * four splayed tapered legs, two rounded back posts leaning back, and two
 * horizontal back slats. Everything is built from primitives so it needs no
 * external assets. Each part gets a thin dark "inverted hull" outline to
 * match the cel-shaded look of the reference sprite.
 *
 * Units are arbitrary; the chair is ~1.8 units tall and sits on y = 0.
 */

const WOOD_BASE = "#f3cf8c";
const WOOD_GRAIN = "#d3a35c";
const OUTLINE_COLOR = 0x6b4a22;
const OUTLINE_THICKNESS = 0.012;

const SEAT_TOP = 0.93;
const SEAT_THICKNESS = 0.12;
const SEAT_WIDTH = 1.0;
const SEAT_DEPTH = 0.95;
const LEG_SPLAY = THREE.MathUtils.degToRad(3);
const BACK_TILT = THREE.MathUtils.degToRad(6);

export interface ChairModel {
  group: THREE.Group;
  dispose: () => void;
}

type GrainDirection = "horizontal" | "vertical";

/** Faint procedural wood grain so the flat wood colour is not perfectly uniform. */
function createWoodTexture(direction: GrainDirection): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    // Extremely unlikely, but fall back to an untextured canvas rather than throw.
    return new THREE.CanvasTexture(canvas);
  }

  ctx.fillStyle = WOOD_BASE;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = WOOD_GRAIN;
  ctx.lineCap = "round";
  const streaks = 14;
  for (let i = 0; i < streaks; i++) {
    const offset = ((i + 0.5) / streaks) * size + (Math.sin(i * 12.9898) * 6);
    ctx.globalAlpha = 0.05 + ((i * 7) % 5) * 0.015;
    ctx.lineWidth = 1.5 + ((i * 3) % 4) * 0.8;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const wobble = Math.sin(x * 0.045 + i * 1.7) * 3;
      if (x === 0) ctx.moveTo(x, offset + wobble);
      else ctx.lineTo(x, offset + wobble);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (direction === "vertical") {
    texture.center.set(0.5, 0.5);
    texture.rotation = Math.PI / 2;
  }
  return texture;
}

/**
 * Builds a slightly inflated copy of a geometry with smooth normals, used as
 * a back-face-rendered outline shell. Normals and UVs are stripped before
 * merging so hard-edged geometries (like the tapered legs) become welded and
 * inflate without gaps at the corners.
 */
function createOutlineGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.clone();
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  const welded = mergeVertices(geometry);
  geometry.dispose();
  welded.computeVertexNormals();

  const position = welded.getAttribute("position") as THREE.BufferAttribute;
  const normal = welded.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    position.setXYZ(
      i,
      position.getX(i) + normal.getX(i) * OUTLINE_THICKNESS,
      position.getY(i) + normal.getY(i) * OUTLINE_THICKNESS,
      position.getZ(i) + normal.getZ(i) * OUTLINE_THICKNESS,
    );
  }
  position.needsUpdate = true;
  return welded;
}

/** A square-section prism that tapers from `topHalfWidth` to `bottomHalfWidth`. Origin at the top. */
function createTaperedPrism(
  topHalfWidth: number,
  bottomHalfWidth: number,
  height: number,
): THREE.BufferGeometry {
  // A 4-segment cylinder is a square prism; its radius is measured to the corners.
  const geometry = new THREE.CylinderGeometry(
    topHalfWidth * Math.SQRT2,
    bottomHalfWidth * Math.SQRT2,
    height,
    4,
    1,
  );
  geometry.rotateY(Math.PI / 4);
  geometry.translate(0, -height / 2, 0);
  return geometry;
}

/** Seat slab, slightly narrower at the back than the front. */
function createSeatGeometry(): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(SEAT_WIDTH, SEAT_THICKNESS, SEAT_DEPTH, 3, 0.03);
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    const frontness = (z + SEAT_DEPTH / 2) / SEAT_DEPTH; // 0 at back, 1 at front
    const scale = 0.88 + 0.12 * frontness;
    position.setX(i, position.getX(i) * scale);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

export function buildChair(): ChairModel {
  const group = new THREE.Group();
  group.name = "chair";

  const horizontalGrain = createWoodTexture("horizontal");
  const verticalGrain = createWoodTexture("vertical");
  const flatWood = new THREE.MeshStandardMaterial({
    map: horizontalGrain,
    roughness: 0.85,
    metalness: 0,
  });
  const uprightWood = new THREE.MeshStandardMaterial({
    map: verticalGrain,
    roughness: 0.85,
    metalness: 0,
  });
  const outlineMaterial = new THREE.MeshBasicMaterial({
    color: OUTLINE_COLOR,
    side: THREE.BackSide,
  });

  const geometries: THREE.BufferGeometry[] = [];

  const addPart = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    parent: THREE.Object3D,
    name: string,
  ): THREE.Mesh => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const outlineGeometry = createOutlineGeometry(geometry);
    geometries.push(outlineGeometry);
    const outline = new THREE.Mesh(outlineGeometry, outlineMaterial);
    outline.name = `${name}-outline`;
    outline.castShadow = false;
    outline.receiveShadow = false;
    mesh.add(outline);

    parent.add(mesh);
    return mesh;
  };

  // Seat
  const seat = addPart(createSeatGeometry(), flatWood, group, "seat");
  seat.position.y = SEAT_TOP - SEAT_THICKNESS / 2;

  // Legs: tapered, embedded slightly into the seat, splayed outward at the floor.
  const legHeight = SEAT_TOP - SEAT_THICKNESS + 0.04;
  const legGeometry = createTaperedPrism(0.06, 0.045, legHeight);
  const legX = SEAT_WIDTH / 2 - 0.1;
  const legZ = SEAT_DEPTH / 2 - 0.1;
  const legOffsets: Array<[number, number]> = [
    [-legX, legZ],
    [legX, legZ],
    [-legX * 0.92, -legZ],
    [legX * 0.92, -legZ],
  ];
  legOffsets.forEach(([x, z], index) => {
    const leg = addPart(index === 0 ? legGeometry : legGeometry.clone(), uprightWood, group, `leg-${index}`);
    leg.position.set(x, SEAT_TOP - SEAT_THICKNESS + 0.04, z);
    leg.rotation.z = Math.sign(x) * LEG_SPLAY;
    leg.rotation.x = -Math.sign(z) * LEG_SPLAY;
  });

  // Backrest: posts and slats live in a group pivoted at the rear edge of the seat
  // so the whole backrest leans back together.
  const back = new THREE.Group();
  back.name = "backrest";
  back.position.set(0, SEAT_TOP - 0.02, -SEAT_DEPTH / 2 + 0.08);
  back.rotation.x = -BACK_TILT;
  group.add(back);

  const postHeight = 0.89;
  const postX = legX * 0.92;
  const postGeometry = new RoundedBoxGeometry(0.1, postHeight, 0.1, 3, 0.03);
  [-postX, postX].forEach((x, index) => {
    const post = addPart(index === 0 ? postGeometry : postGeometry.clone(), uprightWood, back, `post-${index}`);
    post.position.set(x, postHeight / 2, 0);
  });

  const slatWidth = postX * 2;
  const topSlat = addPart(new RoundedBoxGeometry(slatWidth, 0.16, 0.06, 2, 0.015), flatWood, back, "slat-top");
  topSlat.position.set(0, 0.67, 0);
  const lowerSlat = addPart(new RoundedBoxGeometry(slatWidth, 0.14, 0.06, 2, 0.015), flatWood, back, "slat-lower");
  lowerSlat.position.set(0, 0.36, 0);

  const dispose = () => {
    geometries.forEach((geometry) => geometry.dispose());
    flatWood.dispose();
    uprightWood.dispose();
    outlineMaterial.dispose();
    horizontalGrain.dispose();
    verticalGrain.dispose();
  };

  return { group, dispose };
}
