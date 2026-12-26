import { clamp, lerp } from './util.js';
// Свет и небо по высоте Солнца
const SKY = [
  // alt,  зенит,     горизонт,   свет,      рассеянный, sun, amb, haze
  [-16, 0x040a16, 0x16294a, 0x9db6e6, 0x1f3459, .30, .66, .80],
  [-8, 0x0a1730, 0x37507c, 0x9aa9d8, 0x2f4470, .26, .78, .82],
  [-2, 0x2a4274, 0xe0a88c, 0xe9a08a, 0x5d6a9a, .42, .74, .78],
  [4, 0x36609a, 0xf6d3ae, 0xffb27c, 0x7485b0, 1.0, .58, .72],
  [12, 0x336fae, 0xdfe5e6, 0xffe2bd, 0x7f9bc2, 1.08, .55, .70],
  [30, 0x2a6bae, 0xd5e7f1, 0xfff4e2, 0x86a4c9, 1.10, .54, .68],
];
const rgb = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
export function sky(alt) {
  let i = 0; while (i < SKY.length - 2 && alt > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], f = clamp((alt - a[0]) / (b[0] - a[0]), 0, 1);
  const c = (k) => { const x = rgb(a[k]), y = rgb(b[k]); return x.map((v, j) => lerp(v, y[j], f)); };
  return { top: c(1), hor: c(2), sun: c(3), amb: c(4), si: lerp(a[5], b[5], f), ai: lerp(a[6], b[6], f), hz: lerp(a[7], b[7], f) };
}
const SNOWLINE = [1500, 1600, 2100, 2700, 3100, 3500, 3700, 3700, 3400, 2800, 2200, 1700];
const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;
uniform sampler2D A,Wt;uniform vec2 R;uniform vec4 V;uniform vec3 L,cT,cH,cS,cA;uniform vec2 I;uniform float hz,snow;uniform vec4 sunP;
float pl(vec2 u,float o){u=clamp(u,vec2(.0004,.0012),vec2(.9996,.9988));return texture2D(A,vec2(u.x,(u.y+o)*.25)).r;}
float un(float v){v=v*2.-1.;return sign(v)*v*v*1.1;}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
 vec2 px=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);vec2 u=(px-V.xy)/V.zw;
 float hy=max(V.y+V.w*mix(.04,.30,smoothstep(0.,.2,V.y/R.y)),1.);float k=clamp(px.y/hy,0.,1.);
 vec3 s=mix(cT,cH,pow(k,3.));
 float gd=length((px-sunP.xy)/vec2(V.w*1.9,V.w*.95));s+=cS*sunP.z*exp(-gd*gd*3.2);
 vec3 c=s;
 if(u.y>0.){
  float ep=pl(u,2.);float m=smoothstep(.07,.17,ep)*smoothstep(0.,.06,u.y);
  if(m>0.){
   float e=max(0.,(ep-.2)/.8)*7000.;float d=pl(u,3.);float w=texture2D(Wt,u).r*(1.-smoothstep(.97,1.,u.y));
   vec3 n=normalize(vec3(-un(pl(u,0.))*2.7,un(pl(u,1.))*2.7,1.));n=normalize(mix(n,vec3(0.,0.,1.),smoothstep(.97,1.01,u.y)));
   float lam=pow(max(dot(n,L),0.),.9);
   vec3 b=mix(vec3(.70,.67,.57),vec3(.52,.56,.45),smoothstep(450.,1000.,e));b=mix(b,vec3(.35,.43,.38),smoothstep(1200.,2300.,e));
   float sn=clamp((e-snow)/800.+(n.z-.8)*.9,0.,1.);b=mix(b,vec3(.97,.98,1.),sn);
   vec3 g=b*(cS*I.x*lam*1.12+cA*I.y*(.5+.5*n.z));
   vec3 wc=mix(cT*.8,cH,.18+.5*d);g=mix(g,wc,smoothstep(.25,.75,w));
   float f=d*d*hz*clamp(1.-(e-1500.)/9000.,.4,1.);g=mix(g,cH,f);
   c=mix(s,g,m);
  }
 }
 gl_FragColor=vec4(c+(hash(px)-.5)/200.,1.);
}`;
const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src.href; });
export class Relief {
  constructor(canvas) { this.c = canvas; this.ready = false; }
  async load() {
    const [a, w] = await Promise.all([image(new URL('../assets/relief.webp', import.meta.url)), image(new URL('../assets/water.webp', import.meta.url))]);
    const gl = this.gl = this.c.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL недоступен');
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'p'), 2, gl.FLOAT, false, 0, 0);
    [a, w].forEach((im, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, im);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    });
    this.u = {}; for (const n of ['A', 'Wt', 'R', 'V', 'L', 'cT', 'cH', 'cS', 'cA', 'I', 'hz', 'snow', 'sunP']) this.u[n] = gl.getUniformLocation(p, n);
    gl.uniform1i(this.u.A, 0); gl.uniform1i(this.u.Wt, 1); this.ready = true;
  }
  draw(w, h, rect, sun, month) {
    if (!this.ready) return;
    const gl = this.gl, dpr = Math.min(devicePixelRatio || 1, w < 700 ? 1.75 : 2), W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; gl.viewport(0, 0, W, H); }
    const s = sky(sun.alt), up = clamp((sun.alt + 6) / 8, 0, 1);
    const az = lerp(140, sun.az, up) * Math.PI / 180, al = lerp(35, Math.max(sun.alt, 9), up) * Math.PI / 180, u = this.u;
    gl.uniform2f(u.R, W, H); gl.uniform4f(u.V, rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr);
    gl.uniform3f(u.L, Math.sin(az) * Math.cos(al), Math.cos(az) * Math.cos(al), Math.sin(al));
    gl.uniform3fv(u.cT, s.top); gl.uniform3fv(u.cH, s.hor); gl.uniform3fv(u.cS, s.sun); gl.uniform3fv(u.cA, s.amb);
    gl.uniform2f(u.I, s.si, s.ai); gl.uniform1f(u.hz, s.hz); gl.uniform1f(u.snow, SNOWLINE[month]);
    const glow = clamp((sun.alt + 9) / 9, 0, 1) * clamp((26 - sun.alt) / 20, 0, 1) * .34;
    gl.uniform4f(u.sunP, (rect.x + rect.w * (.5 + (sun.az - 180) / 200)) * dpr, (rect.y + rect.h * (.29 - sun.alt / 90)) * dpr, glow, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
