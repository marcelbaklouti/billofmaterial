const PLACEMENT = `
attribute vec3 assembledPosition;
attribute vec3 explodedPosition;
attribute vec3 partScale;
attribute vec4 motion;
attribute vec4 condition;

uniform float uExplode;
uniform float uFocusing;

const float STAGGER = 0.55;

float partProgress() {
  float raw = clamp(uExplode * (1.0 + STAGGER) - motion.z * STAGGER, 0.0, 1.0);
  return raw * raw * (3.0 - 2.0 * raw);
}

vec3 partCentre() {
  return mix(assembledPosition, explodedPosition, partProgress());
}

mat3 partRotation() {
  float angle = motion.x + partProgress() * motion.y * 6.2831853;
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

void main() {
  mat3 rotation = partRotation();
  float swell = 1.0 + 0.12 * max(condition.z, 0.0);
  vec3 world = partCentre() + rotation * (position * partScale * swell);
  vNormal = normalize(rotation * (normal / partScale));
  vLocal = position;
  vCondition = condition;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  gl_Position.z -= uFocusing * step(-0.5, condition.z) * 0.4;
}
`

export const surfaceFragmentShader = `
precision highp float;

uniform vec3 uView;
uniform vec3 uMetalLight;
uniform vec3 uMetalShade;
uniform vec3 uPaper;
uniform vec3 uAccent;
uniform vec3 uHeat[4];
uniform float uTime;

varying vec3 vNormal;
varying vec3 vLocal;
varying vec4 vCondition;

float noise(vec3 point) {
  vec3 cell = floor(point);
  vec3 blend = fract(point);
  blend = blend * blend * (3.0 - 2.0 * blend);
  vec3 weights = vec3(1.0, 57.0, 113.0);
  float base = dot(cell, weights);
  vec4 corners = fract(sin(vec4(base, base + 1.0, base + 57.0, base + 58.0)) * 43758.5453);
  vec4 upper = fract(sin(vec4(base + 113.0, base + 114.0, base + 170.0, base + 171.0)) * 43758.5453);
  vec4 along = mix(corners, upper, blend.z);
  vec2 across = mix(along.xz, along.yw, blend.x);
  return mix(across.x, across.y, blend.y);
}

vec3 heatColor(float heat) {
  float position = clamp(heat * 4.0 - 1.0, 0.0, 3.0);
  if (position < 1.0) return mix(uHeat[0], uHeat[1], position);
  if (position < 2.0) return mix(uHeat[1], uHeat[2], position - 1.0);
  return mix(uHeat[2], uHeat[3], position - 2.0);
}

void main() {
  float heat = vCondition.x;
  float reveal = vCondition.y;
  float focus = vCondition.z;

  float cut = mix(-1.95, 1.95, reveal);
  if (vLocal.x > cut || reveal <= 0.001) discard;

  vec3 normal = normalize(vNormal);
  vec3 reflected = reflect(-uView, normal);
  float facing = clamp(dot(normal, uView), 0.0, 1.0);

  float radius = length(vLocal.yz);
  float isFace = smoothstep(0.8, 0.98, abs(normal.x));
  float turning = sin(radius * 150.0) * 0.5 + 0.5;
  float brushed = mix(0.0, (turning - 0.5) * 0.07, isFace);
  float angle = atan(vLocal.z, vLocal.y);
  float anisotropic = isFace * pow(abs(cos(angle - 0.9)), 14.0) * 0.32;

  float sky = smoothstep(-0.75, 0.85, reflected.y + reflected.z * 0.25);
  float softbox = smoothstep(0.62, 0.9, dot(reflected, normalize(vec3(0.35, 0.9, 0.3))));
  float strip = smoothstep(0.09, 0.0, abs(reflected.y - 0.12)) * 0.22;
  float light = clamp(sky + brushed + anisotropic - strip, 0.0, 1.0);

  vec3 metal = mix(uMetalShade, uMetalLight, light);
  metal += softbox * 0.28 * uMetalLight;
  metal *= mix(0.78, 1.0, smoothstep(0.0, 0.45, facing));

  float tint = smoothstep(0.08, 0.5, heat);
  vec3 hot = heatColor(heat);
  vec3 tempered = hot * (0.58 + 0.62 * light) + softbox * 0.16;
  float drift = noise(vLocal * vec3(1.3, 3.0, 3.0) + vec3(uTime * 0.35, -uTime * 0.5, uTime * 0.22));
  float glow = smoothstep(0.7, 1.0, heat) * smoothstep(0.3, 1.0, facing * 0.6 + drift * 0.6);
  tempered = mix(tempered, mix(hot, vec3(1.0, 0.68, 0.16), 0.8), glow * 0.7);
  vec3 color = mix(metal, tempered, tint * 0.94);

  float machining = smoothstep(0.42, 0.0, cut - vLocal.x) * (1.0 - smoothstep(0.96, 1.0, reveal));
  color = mix(color, uAccent, machining);

  color = mix(color, uPaper, clamp(-focus, 0.0, 1.0) * 0.86);
    gl_FragColor = vec4(color, 1.0);
}
`

export const edgeVertexShader = `
${PLACEMENT}
varying vec4 vCondition;

void main() {
  float swell = 1.0 + 0.12 * max(condition.z, 0.0);
  vec3 world = partCentre() + partRotation() * (position * partScale * swell);
  vCondition = condition;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  gl_Position.z -= uFocusing * step(-0.5, condition.z) * 0.4;
}
`

export const edgeFragmentShader = `
precision highp float;

uniform vec3 uInk;
uniform vec3 uAccent;
varying vec4 vCondition;

void main() {
  float ghost = 1.0 - smoothstep(0.0, 1.0, vCondition.y);
  float dimmed = clamp(-vCondition.z, 0.0, 1.0);
  float focused = clamp(vCondition.z, 0.0, 1.0);
  float opacity = mix(0.62, 0.3, ghost) * mix(1.0, 0.24, dimmed);
  gl_FragColor = vec4(mix(uInk, uAccent, max(focused, ghost * 0.55)), max(opacity, focused));
}
`

export const haloVertexShader = `
${PLACEMENT}
varying vec2 vOffset;
varying float vStrength;
varying float vHeat;

void main() {
  float size = max(partScale.y, partScale.x) * 2.1;
  vec4 view = viewMatrix * vec4(partCentre(), 1.0);
  view.xy += position.xy * size;
  view.z -= size;
  vOffset = position.xy;
  vHeat = condition.x;
  vStrength = smoothstep(0.55, 1.0, condition.x) * condition.y * (1.0 - clamp(-condition.z, 0.0, 1.0));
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
  vec3 color = mix(uHeat[2], uHeat[3], smoothstep(0.75, 1.0, vHeat));
  gl_FragColor = vec4(color, falloff * vStrength * uHaloStrength * breathing);
}
`

export const shaftVertexShader = `
attribute vec3 explodedPosition;
uniform float uExplode;

void main() {
  float progress = uExplode * uExplode * (3.0 - 2.0 * uExplode);
  vec3 world = mix(position, explodedPosition, progress);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`

export const shaftFragmentShader = `
precision highp float;
uniform vec3 uInk;
uniform float uOpacity;

void main() {
  gl_FragColor = vec4(uInk, uOpacity);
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
