"use client";

import { prefersReducedMotion } from "@maltor/ui/hooks/use-size-morph";
import { cn } from "cn";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

type RgbTriplet = readonly [number, number, number];
type Palette = readonly [RgbTriplet, RgbTriplet, RgbTriplet];

// Normalized RGB triples (0..1) fed directly to WebGL shader uniforms so shader
// fills stay smooth across tiers without raw hex color strings in component styles.
const PALETTES: readonly [Palette, ...Palette[]] = [
  [
    [0.831, 0.831, 0.847],
    [0.631, 0.631, 0.667],
    [0.957, 0.957, 0.961],
  ],
  [
    [0.576, 0.773, 0.992],
    [0.231, 0.51, 0.965],
    [0.859, 0.918, 0.996],
  ],
  [
    [0.647, 0.706, 0.988],
    [0.388, 0.4, 0.945],
    [0.878, 0.906, 1],
  ],
  [
    [0.655, 0.545, 0.98],
    [0.486, 0.227, 0.929],
    [0.929, 0.914, 0.996],
  ],
  [
    [0.376, 0.647, 0.98],
    [0.659, 0.333, 0.969],
    [0.961, 0.816, 0.996],
  ],
];

const FALLBACK_GRADIENTS: readonly string[] = [
  "bg-linear-to-r from-foreground/5 to-foreground/20",
  "bg-linear-to-r from-chart-1/30 to-chart-1",
  "bg-linear-to-r from-chart-4/30 to-chart-4/80",
  "bg-linear-to-r from-chart-4/40 to-chart-4",
  "bg-linear-to-r from-chart-1 via-chart-4 to-chart-5",
];

const VERTEX_SHADER = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform vec2 resolution;
uniform float time;
uniform float level;
uniform vec3 start;
uniform vec3 end;
uniform vec3 glow;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = p * 2.02 + vec2(3.1, 1.7);
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  float aspect = resolution.x / resolution.y;
  float speed = 0.18 + 1.4 * level;
  vec2 p = vec2(uv.x * aspect * 0.55, uv.y * 0.9);
  vec2 warp = vec2(
    fbm(p + vec2(-time * speed, time * 0.15)),
    fbm(p + vec2(4.3, 2.1) - vec2(time * speed * 0.8, 0.0))
  );
  float field = fbm(p * 1.4 + warp * 1.6 - vec2(time * speed * 1.2, 0.0));

  vec3 color = mix(start, end, smoothstep(0.0, 1.0, uv.x));
  float sheen = smoothstep(0.35, 0.95, field) * (0.35 + 0.65 * uv.x);
  color = mix(color, glow, sheen * (0.35 + 0.45 * level));

  float core = exp(-pow((1.0 - uv.x) * aspect * 1.6, 2.0)) * level;
  color = mix(color, glow, core * 0.55);

  float sparkle = 0.0;
  if (level > 0.6) {
    vec2 cell = floor(vec2(uv.x * aspect * 7.0 - time * 0.6, uv.y * 7.0));
    float seed = hash(cell);
    vec2 local = fract(vec2(uv.x * aspect * 7.0 - time * 0.6, uv.y * 7.0)) - 0.5;
    float twinkle = pow(0.5 + 0.5 * sin(time * (2.5 + seed * 5.0) + seed * 40.0), 4.0);
    float dot = smoothstep(0.2, 0.0, length(local + (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.5));
    sparkle = step(0.55, seed) * dot * twinkle * smoothstep(0.6, 1.0, level) * smoothstep(0.15, 0.6, uv.x);
  }
  color = mix(color, vec3(1.0), sparkle);

  float alpha = smoothstep(0.0, 0.45, uv.x) * (0.55 + 0.45 * level);
  alpha = max(alpha, sparkle);
  gl_FragColor = vec4(color * alpha, alpha);
}
`;

const compileShader = (
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null => {
  const shader = gl.createShader(type);
  if (shader === null) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
};

interface Target {
  readonly level: number;
  readonly palette: Palette;
}

const startFill = (
  canvas: HTMLCanvasElement,
  target: RefObject<Target>
): (() => void) | null => {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    powerPreference: "low-power",
  });
  if (gl === null) {
    return null;
  }

  let vertex: WebGLShader | null = null;
  let fragment: WebGLShader | null = null;
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let frame = 0;

  // Release every allocated GL handle and force context loss on both init
  // failure and teardown so rapid popover opens never exhaust browser WebGL slots.
  const cleanup = (): void => {
    if (frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    if (buffer !== null) {
      gl.deleteBuffer(buffer);
      buffer = null;
    }
    if (program !== null) {
      gl.deleteProgram(program);
      program = null;
    }
    if (vertex !== null) {
      gl.deleteShader(vertex);
      vertex = null;
    }
    if (fragment !== null) {
      gl.deleteShader(fragment);
      fragment = null;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };

  try {
    vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    program = gl.createProgram();
    if (vertex === null || fragment === null || program === null) {
      cleanup();
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
      cleanup();
      return null;
    }
    gl.useProgram(program);

    buffer = gl.createBuffer();
    if (buffer === null) {
      cleanup();
      return null;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, "position");
    if (position < 0) {
      cleanup();
      return null;
    }
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  } catch {
    cleanup();
    return null;
  }

  const uniforms = {
    resolution: gl.getUniformLocation(program, "resolution"),
    time: gl.getUniformLocation(program, "time"),
    level: gl.getUniformLocation(program, "level"),
    start: gl.getUniformLocation(program, "start"),
    end: gl.getUniformLocation(program, "end"),
    glow: gl.getUniformLocation(program, "glow"),
  };

  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform2f(uniforms.resolution, width, height);
  };

  const still = prefersReducedMotion();
  const current = {
    level: target.current.level,
    colors: target.current.palette.map((triplet): [number, number, number] => [
      ...triplet,
    ]),
  };
  const offset = 17.5;
  let previous = performance.now();

  const draw = (now: number) => {
    const blend = still ? 1 : 1 - Math.exp(-((now - previous) / 1000) * 9);
    previous = now;
    const goal = target.current;
    current.level += (goal.level - current.level) * blend;
    current.colors = current.colors.map(
      (rgb, index): [number, number, number] => {
        const next = goal.palette[index] ?? goal.palette[0];
        return [
          rgb[0] + (next[0] - rgb[0]) * blend,
          rgb[1] + (next[1] - rgb[1]) * blend,
          rgb[2] + (next[2] - rgb[2]) * blend,
        ];
      }
    );
    resize();
    gl.uniform1f(uniforms.time, still ? offset : offset + now / 1000);
    gl.uniform1f(uniforms.level, current.level);
    gl.uniform3fv(uniforms.start, current.colors[0] ?? [0, 0, 0]);
    gl.uniform3fv(uniforms.end, current.colors[1] ?? [0, 0, 0]);
    gl.uniform3fv(uniforms.glow, current.colors[2] ?? [0, 0, 0]);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!still) {
      frame = requestAnimationFrame(draw);
    }
  };
  frame = requestAnimationFrame(draw);

  return cleanup;
};

export interface EffortFillProps {
  /** Normalized effort level from `0` (lowest) to `1` (highest). */
  readonly level: number;
  readonly className?: string;
}

/**
 * Animated shader fill for the reasoning effort slider track with an automatic
 * semantic Tailwind gradient fallback when WebGL is unavailable.
 */
export const EffortFill = ({ level, className }: EffortFillProps) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const clamped = Math.min(1, Math.max(0, level));
  const tier = Math.round(clamped * (PALETTES.length - 1));
  const palette: Palette = PALETTES[tier] ?? PALETTES[0];
  const target = useRef<Target>({ level: clamped, palette });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    target.current = { level: clamped, palette };
  }, [clamped, palette]);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return () => {
        // Host element not mounted.
      };
    }
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full rtl:-scale-x-100";
    host.append(canvas);
    const stop = startFill(canvas, target);
    if (stop === null) {
      canvas.remove();
      setFailed(true);
      return () => {
        // WebGL unavailable; semantic CSS gradient fallback active.
      };
    }
    return () => {
      stop();
      canvas.remove();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "absolute inset-0",
        failed && FALLBACK_GRADIENTS[tier],
        className
      )}
      data-slot="composer-effort-fill"
      ref={hostRef}
    />
  );
};
