import { BOLT_SHANK_LENGTH } from "./layout"

const BOLT_REACH = BOLT_SHANK_LENGTH.toFixed(3)

const PLACEMENT = `
attribute vec3 assembledPosition;
attribute vec3 explodedPosition;
attribute vec2 partSize;
attribute float holeEnd;
attribute vec4 motion;
attribute vec4 condition;
attribute vec2 shaftDepth;

uniform float uExplode;
uniform float uFocusing;
uniform float uSpin;
uniform float uRadius;
uniform vec3 uView;

const float STAGGER = 0.55;

float partProgress() {
  float raw = clamp(uExplode * (1.0 + STAGGER) - motion.z * STAGGER, 0.0, 1.0);
  return raw * raw * (3.0 - 2.0 * raw);
}

vec3 partCentre() {
  float progress = partProgress();
  vec3 centre = mix(assembledPosition, explodedPosition, progress);
  float depth = mix(shaftDepth.x, shaftDepth.y, progress);
  float angle = uSpin * motion.w;
  float cosine = cos(angle);
  float sine = sin(angle);
  float height = centre.y;
  float offset = centre.z - depth;
  return vec3(
    centre.x,
    height * cosine - offset * sine,
    depth + height * sine + offset * cosine
  );
}

float distanceFade(vec3 world) {
  return smoothstep(0.15, -1.0, dot(world, uView) / uRadius) * 0.5;
}

mat3 partRotation() {
  float angle = motion.x + partProgress() * motion.y * 6.2831853 + uSpin * motion.w;
  float cosine = cos(angle);
  float sine = sin(angle);
  return mat3(1.0, 0.0, 0.0, 0.0, cosine, sine, 0.0, -sine, cosine);
}
`

export const surfaceVertexShader = `
${PLACEMENT}
varying vec3 vNormal;
varying vec3 vLocal;
varying vec4 vCondition;
varying float vFade;
varying vec3 vWorldOffset;

void main() {
  mat3 rotation = partRotation();
  float swell = 1.0 + 0.12 * max(condition.z, 0.0);
  vec3 offset = rotation * (position * swell);
  vec3 world = partCentre() + offset;
  vWorldOffset = offset / max(partSize.y, 0.001);
  vNormal = normalize(rotation * (normal));
  vLocal = vec3(position.x / partSize.x, position.yz);
  vCondition = condition;
  vFade = distanceFade(world);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  gl_Position.z -= uFocusing * step(-0.5, condition.z) * 0.4;
}
`

export const surfaceFragmentShader = `
precision highp float;

uniform vec3 uView;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uMetalLight;
uniform vec3 uMetalShade;
uniform vec3 uPaper;
uniform vec3 uAccent;
uniform vec3 uHeat[4];
uniform float uTime;

varying vec3 vNormal;
varying vec3 vLocal;
varying vec4 vCondition;
varying float vFade;
varying vec3 vWorldOffset;

vec3 heatColor(float heat) {
  float position = clamp(heat * 4.0 - 1.0, 0.0, 3.0);
  if (position < 1.0) return mix(uHeat[0], uHeat[1], position);
  if (position < 2.0) return mix(uHeat[1], uHeat[2], position - 1.0);
  return mix(uHeat[2], uHeat[3], position - 2.0);
}

float panel(vec2 direction, vec2 centre, vec2 size, float softness) {
  vec2 edge = abs(direction - centre) - size;
  return smoothstep(softness, -softness, max(edge.x, edge.y));
}

void main() {
  float heat = vCondition.x;
  float reveal = vCondition.y;
  float focus = vCondition.z;

  float cut = mix(-1.95, 1.95, reveal);
  if (vLocal.x > cut || reveal <= 0.001) discard;

  vec3 normal = normalize(vNormal);
  float facing = clamp(dot(normal, uView), 0.0, 1.0);
  vec2 studio = vec2(dot(normal, uRight), dot(normal, uUp));

  float radius = length(vLocal.yz);
  float isFace = smoothstep(0.8, 0.98, abs(normal.x));
  float grooves = (sin(radius * 95.0) * 0.5 + 0.5) * isFace;
  vec2 across = vec2(dot(vWorldOffset, uRight), dot(vWorldOffset, uUp));
  float around = atan(across.y, across.x);
  float sweep = isFace * (pow(abs(cos(around - 0.95)), 9.0) * 0.62 + pow(abs(cos(around + 0.35)), 26.0) * 0.3);
  float slope = isFace * clamp(across.y * 0.16 - across.x * 0.08, -0.16, 0.2);

  float ceiling = panel(studio, vec2(-0.1, 0.74), vec2(0.6, 0.14), 0.12);
  float key = panel(studio, vec2(-0.66, 0.2), vec2(0.1, 0.4), 0.08);
  float fill = panel(studio, vec2(0.78, -0.05), vec2(0.06, 0.45), 0.08) * 0.5;
  float ambient = smoothstep(-0.7, 1.1, studio.y) * 0.3 + facing * 0.08;
  float light = ambient + slope + ceiling * 0.62 + key * 0.55 + fill + sweep - grooves * 0.05;
  float specular = smoothstep(0.62, 1.15, light);
  float rim = pow(1.0 - facing, 3.5) * 0.35;

  vec3 metal = mix(uMetalShade, uMetalLight, clamp(light + rim, 0.0, 1.0));

  vec3 hot = heatColor(heat);
  float pulse = smoothstep(0.88, 1.0, heat) * (0.14 + 0.08 * sin(uTime * 2.2));
  float action = smoothstep(0.25, 0.5, heat);
  float base = mix(0.14, 0.4, action);
  vec3 anodized = hot * (base + 0.78 * clamp(light, 0.0, 1.0) + pulse) + vec3(specular * mix(0.12, 0.38, action)) + hot * rim;
  float tint = smoothstep(0.04, 0.24, heat);
  vec3 color = mix(metal, anodized, tint);

  float machining = smoothstep(0.42, 0.0, cut - vLocal.x) * (1.0 - smoothstep(0.96, 1.0, reveal));
  color = mix(color, uAccent, machining);

  color = mix(color, uPaper, vFade * (1.0 - clamp(focus, 0.0, 1.0)));
  color = mix(color, uPaper, clamp(-focus, 0.0, 1.0) * 0.88);

  gl_FragColor = vec4(color, 1.0);
}
`

export const edgeVertexShader = `
${PLACEMENT}
varying vec4 vCondition;
varying float vFade;

void main() {
  float swell = 1.0 + 0.12 * max(condition.z, 0.0);
  vec3 world = partCentre() + partRotation() * (position * swell);
  vCondition = condition;
  vFade = distanceFade(world);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  gl_Position.z -= uFocusing * step(-0.5, condition.z) * 0.4;
}
`

export const edgeFragmentShader = `
precision highp float;

uniform vec3 uInk;
uniform vec3 uAccent;
uniform float uEdgeStrength;
varying vec4 vCondition;
varying float vFade;

void main() {
  float ghost = 1.0 - smoothstep(0.0, 1.0, vCondition.y);
  float dimmed = clamp(-vCondition.z, 0.0, 1.0);
  float focused = clamp(vCondition.z, 0.0, 1.0);
  float opacity = mix(uEdgeStrength, 0.34, ghost) * mix(1.0, 0.4, dimmed) * (1.0 - vFade);
  gl_FragColor = vec4(mix(uInk, uAccent, focused), max(opacity, focused * 0.9));
}
`

export const haloVertexShader = `
${PLACEMENT}
varying vec2 vOffset;
varying float vStrength;
varying float vHeat;

void main() {
  float size = partSize.y * 1.75;
  vec4 view = viewMatrix * vec4(partCentre(), 1.0);
  view.xy += position.xy * size;
  view.z -= size;
  vOffset = position.xy;
  vHeat = condition.x;
  vStrength = smoothstep(0.8, 1.0, condition.x) * condition.y * (1.0 - clamp(-condition.z, 0.0, 1.0));
  gl_Position = projectionMatrix * view;
  if (vStrength < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

export const haloFragmentShader = `
precision highp float;

uniform vec3 uHeat[4];
uniform float uHaloStrength;
uniform float uTime;
varying vec2 vOffset;
varying float vStrength;
varying float vHeat;

void main() {
  float distanceFromCentre = length(vOffset);
  float falloff = pow(max(1.0 - distanceFromCentre, 0.0), 1.8);
  float breathing = 0.9 + 0.1 * sin(uTime * 1.6 + vHeat * 20.0);
  vec3 color = uHeat[3];
  gl_FragColor = vec4(color, falloff * vStrength * uHaloStrength * breathing);
}
`

export const shaftVertexShader = `
attribute vec2 assembledSpan;
attribute vec2 explodedSpan;
attribute vec4 condition;
attribute vec2 shaftDepth;

uniform float uExplode;
uniform float uFocusing;
uniform float uSpin;
uniform float uRadius;
uniform vec3 uView;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vCondition;
varying float vFade;

void main() {
  float progress = uExplode * uExplode * (3.0 - 2.0 * uExplode);
  vec2 span = mix(assembledSpan, explodedSpan, progress);
  vec3 world = vec3(
    mix(span.x, span.y, position.x + 0.5),
    position.y,
    position.z + mix(shaftDepth.x, shaftDepth.y, progress)
  );
  vNormal = normal;
  vWorld = vec3(world.x, position.yz);
  vCondition = condition;
  vFade = smoothstep(0.15, -1.0, dot(world, uView) / uRadius) * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`

export const shaftFragmentShader = `
precision highp float;

uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uView;
uniform vec3 uMetalLight;
uniform vec3 uMetalShade;
uniform vec3 uPaper;
uniform float uSpin;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vCondition;
varying float vFade;

void main() {
  vec3 normal = normalize(vNormal);
  float thread = vWorld.x * 58.0 + atan(vWorld.z, vWorld.y) - uSpin;
  normal = normalize(normal + vec3(cos(thread) * 0.5 * (1.0 - abs(normal.x)), 0.0, 0.0));
  vec2 studio = vec2(dot(normal, uRight), dot(normal, uUp));
  float facing = clamp(dot(normal, uView), 0.0, 1.0);
  float light = smoothstep(-0.6, 1.1, studio.y) * 0.34
    + smoothstep(0.24, 0.0, abs(studio.y - 0.55)) * 0.6
    + pow(1.0 - facing, 3.0) * 0.2
    + sin(thread) * 0.06;
  vec3 color = mix(uMetalShade, uMetalLight, clamp(light, 0.0, 1.0));
  color = mix(color, uPaper, vFade);
  color = mix(color, uPaper, clamp(-vCondition.z, 0.0, 1.0) * 0.8);
  gl_FragColor = vec4(color, 1.0);
}
`

export const leaderVertexShader = `
${PLACEMENT}
varying float vOpacity;

void main() {
  float progress = partProgress();
  vec3 world = partCentre();
  float mouth = mix(assembledPosition.x, holeEnd, progress);
  world.x = mix(world.x - ${BOLT_REACH}, mouth, position.x);
  vOpacity = progress * (1.0 - clamp(-condition.z, 0.0, 1.0) * 0.8) * (1.0 - distanceFade(world));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`

export const leaderFragmentShader = `
precision highp float;
uniform vec3 uInk;
varying float vOpacity;

void main() {
  gl_FragColor = vec4(uInk, 0.34 * vOpacity);
}
`

export const routeVertexShader = `
attribute float along;
varying float vAlong;

void main() {
  vAlong = along;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`

export const routeFragmentShader = `
precision highp float;
uniform vec3 uAccent;
uniform float uTime;
varying float vAlong;

void main() {
  float pulse = fract(vAlong * 1.6 - uTime * 0.9);
  float dash = smoothstep(0.0, 0.08, pulse) * (1.0 - smoothstep(0.62, 0.7, pulse));
  gl_FragColor = vec4(uAccent, 0.35 + 0.65 * dash);
}
`
