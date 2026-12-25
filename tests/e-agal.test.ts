import { describe, expect, it } from "vitest";
import { AGALMiniAssembler } from "../src/utils3D/AGALMiniAssembler";

const vs = (src: string) => AGALMiniAssembler.assemble("vertex", src).glsl;
const fs = (src: string) => AGALMiniAssembler.assemble("fragment", src).glsl;

describe("AGAL → GLSL", () => {
  it("programa clássico de vértice e fragmento", () => {
    const v = vs("m44 op, va0, vc0\nmov v0, va1 // cor");
    expect(v).toContain("attribute vec4 va0;");
    expect(v).toContain("attribute vec4 va1;");
    expect(v).toContain("uniform vec4 vc[4];");
    expect(v).toContain("varying vec4 v0;");
    expect(v).toContain("sts_op = vec4(dot(va0, vc[0]), dot(va0, vc[1]), dot(va0, vc[2]), dot(va0, vc[3]));");
    expect(v).toContain("v0 = va1;");
    expect(v).toContain("gl_Position = vec4(sts_op.x, sts_op.y * sts_yflip, sts_op.z * 2.0 - sts_op.w, sts_op.w);");

    const f = fs("mov oc, v0");
    expect(f).toContain("varying vec4 v0;");
    expect(f).toContain("sts_oc = v0;");
    expect(f).toContain("gl_FragColor = sts_oc;");
  });

  it("textura com flags", () => {
    const p = AGALMiniAssembler.assemble("fragment", "tex ft0, v0, fs0 <2d,linear,repeat,miplinear>\nmov oc, ft0");
    expect(p.glsl).toContain("uniform sampler2D fs0;");
    expect(p.glsl).toContain("ft0 = texture2D(fs0, (v0).xy);");
    expect(p.samplers).toEqual([
      { index: 0, dimension: "2d", filter: "linear", mipFilter: "miplinear", wrap: "repeat", bias: 0, ignoreSampler: false },
    ]);
    const cube = fs("tex ft1, v0.xyz, fs2 <cube,clamp,nearest,-0.5>\nmov oc, ft1");
    expect(cube).toContain("uniform samplerCube fs2;");
    expect(cube).toContain("textureCube(fs2, (v0.xyzz).xyz, -0.5000)");
  });

  it("iluminação: nrm, dp3, sat, máscaras e swizzles", () => {
    const g = fs("nrm ft0.xyz, v1\ndp3 ft1, ft0, fc0\nsat ft1, ft1\nmul ft2.xyz, ft1.x, fc1.rgb\nadd ft2.w, fc2.w, fc2.w\nmov oc, ft2");
    expect(g).toContain("ft0.xyz = (vec4(normalize((v1).xyz), 0.0)).xyz;");
    expect(g).toContain("ft1 = vec4(dot((ft0).xyz, (fc[0]).xyz));");
    expect(g).toContain("ft1 = clamp(ft1, 0.0, 1.0);");
    expect(g).toContain("ft2.xyz = (ft1.xxxx * fc[1].xyzz).xyz;");
    expect(g).toContain("ft2.w = (fc[2].wwww + fc[2].wwww).w;");
    expect(g).toContain("uniform vec4 fc[3];");
  });

  it("cobre todos os opcodes do AGAL 1", () => {
    const two = ["add", "sub", "mul", "div", "min", "max", "pow", "dp3", "dp4", "sge", "slt", "seq", "sne"];
    const one = ["mov", "rcp", "frc", "sqt", "rsq", "log", "exp", "sin", "cos", "abs", "neg", "sat"];
    const src = [
      ...two.map((o) => `${o} vt0, va0, vc0`),
      ...one.map((o) => `${o} vt0, va0`),
      "nrm vt0.xyz, va0",
      "crs vt0.xyz, va0, vc0",
      "m33 vt1.xyz, va0, vc4",
      "m34 vt1.xyz, va0, vc8",
      "m44 op, vt0, vc12",
    ].join("\n");
    const g = vs(src);
    expect(g).toContain("vt0 = log2(va0);");
    expect(g).toContain("vt0 = exp2(va0);");
    expect(g).toContain("vt0 = inversesqrt(va0);");
    expect(g).toContain("vt0 = vec4(lessThan(va0, vc[0]));");
    expect(g).toContain("vt1.xyz = (vec4(dot((va0).xyz, (vc[4]).xyz), dot((va0).xyz, (vc[5]).xyz), dot((va0).xyz, (vc[6]).xyz), 0.0)).xyz;");
    expect(g).toContain("dot(va0, vc[10])");
    expect(g).toContain("uniform vec4 vc[16];");
    expect(fs("kil ft0.w\nmov oc, fc0")).toContain("if ((ft0.wwww).x < 0.0) discard;");
  });

  it("endereçamento indireto de constantes", () => {
    const g = vs("m44 op, va0, vc[va1.x+4]");
    expect(g).toContain("uniform vec4 vc[128];");
    expect(g).toContain("vc[int(floor(va1.x + 0.001)) + 4]");
    expect(g).toContain("vc[int(floor(va1.x + 0.001)) + 7]");
  });

  it("erros", () => {
    const a = new AGALMiniAssembler();
    expect(() => a.assemble("vertex", "foo vt0, va0")).toThrow(/linha 1.*foo/);
    expect(a.error).toContain("foo");
    expect(a.agalcode).toBeNull();
    expect(() => vs("tex vt0, va0, fs0")).toThrow();
    expect(() => vs("mov vt0, fc0")).toThrow();
    expect(() => fs("mov oc, fc28")).toThrow(/limite/);
    expect(() => vs("add vt0, va0")).toThrow(/operandos/);
  });
});
