// Рантайм компонентов «Шейдеры» кита (mk-shaders): WebGL-фон, 7 пресетов, запасной градиент.
export const KIT_SHADERS_JS_MARK = '/* mk-shaders v1 */';
export const KIT_SHADERS_JS = String.raw`/* mk-shaders v1 */
(function () {
  var W = window;
  if (W.__mkShaders) { try { W.__mkShaders.scan(); } catch (e) {} return; }
  var doc = document;
  var VERT = 'attribute vec2 a;varying vec2 vUv;void main(){vUv=a*0.5+0.5;gl_Position=vec4(a,0.0,1.0);}';
  var FRAG = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec3 uC1;',
    'uniform vec3 uC2;',
    'uniform vec3 uC3;',
    'uniform vec2 uMouse;',
    'uniform float uKind;',
    'uniform float uGrain;',
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);float a=hash(i);float b=hash(i+vec2(1.0,0.0));float c=hash(i+vec2(0.0,1.0));float d=hash(i+vec2(1.0,1.0));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}',
    'float fbm(vec2 p){float s=0.0;float a=0.5;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.02+vec2(1.7,9.2);a*=0.5;}return s;}',
    'void main(){',
    '  vec2 uv=vUv;',
    '  float asp=uRes.x/max(uRes.y,1.0);',
    '  vec2 q=vec2((uv.x-0.5)*asp, uv.y-0.5);',
    '  float t=uTime;',
    '  vec3 col=uC1;',
    '  if(uKind<0.5){',
    '    float n1=fbm(vec2(q.x*1.5+t*0.10, q.y*1.3-t*0.06));',
    '    float n2=fbm(vec2(q.x*1.9-t*0.08+4.0, q.y*1.6+t*0.05));',
    '    col=mix(uC1,uC2,smoothstep(0.05,0.95,uv.x*0.55+n1*0.6));',
    '    col=mix(col,uC3,smoothstep(0.32,0.9,n2*(1.05-uv.y*0.45)));',
    '    col+=uC2*smoothstep(0.35,0.85,n1*0.7+n2*0.5)*0.22;',
    '    col*=0.78+uv.y*0.28;',
    '  } else if(uKind<1.5){',
    '    float w1=sin(q.x*3.0+t*0.55)*0.5+0.5;',
    '    float w2=cos(q.y*3.2-t*0.42)*0.5+0.5;',
    '    col=mix(uC1,uC2,smoothstep(0.12,0.88,w1));',
    '    col=mix(col,uC3,smoothstep(0.18,0.92,w2)*0.82);',
    '    col+=0.06*sin((q.x+q.y)*7.0+t*1.2);',
    '  } else if(uKind<2.5){',
    '    float a1=sin(q.x*5.0+t*0.9)*0.085+sin(q.x*2.3-t*0.6)*0.065;',
    '    float l=smoothstep(-0.05,1.0,uv.y+a1+0.35);',
    '    col=mix(uC1,uC2,l);',
    '    col=mix(col,uC3,smoothstep(0.52,1.05,uv.y+a1*0.8)*0.72);',
    '  } else if(uKind<3.5){',
    '    vec2 g=vec2(uv.x*asp+0.5, uv.y+0.25);',
    '    vec2 f=abs(fract(g*vec2(11.0,15.0)+vec2(0.0,t*0.25))-0.5);',
    '    float line=1.0-smoothstep(0.0,0.045,min(f.x,f.y));',
    '    float hor=exp(-3.0*abs(fract(uv.y*15.0+t*3.0)-0.5));',
    '    float glow=exp(-6.5*length(q-uMouse));',
    '    col=mix(uC1*0.55,uC2,uv.y);',
    '    col+=uC3*(line*0.28+hor*0.12);',
    '    col+=uC3*glow*0.75;',
    '  } else if(uKind<4.5){',
    '    float v=sin(q.x*6.0+t)*sin(q.y*6.0-t*1.3)+sin((q.x+q.y)*4.0+t*0.6);',
    '    col=mix(uC1,uC2,smoothstep(-1.2,1.2,v));',
    '    col=mix(col,uC3,smoothstep(0.35,1.25,v)*0.6);',
    '  } else if(uKind<5.5){',
    '    vec2 m1=vec2(sin(t*0.5)*0.34, cos(t*0.4)*0.24);',
    '    vec2 m2=vec2(cos(t*0.33)*0.4, sin(t*0.6)*0.28);',
    '    float d1=exp(-3.4*length(q-m1));',
    '    float d2=exp(-3.8*length(q-m2));',
    '    float d3=exp(-9.0*length(q-uMouse));',
    '    col=uC1*0.28;',
    '    col+=uC2*d1*0.95;',
    '    col+=uC3*d2*0.85;',
    '    col+=mix(uC2,uC3,0.5)*d3*0.35;',
    '  } else {',
    '    vec2 p=q*2.2;',
    '    float n=fbm(p+vec2(t*0.15,0.0));',
    '    float n2=fbm(p*1.3-n*1.5+vec2(0.0,t*0.1));',
    '    col=mix(uC1,uC2,smoothstep(0.2,0.8,n));',
    '    col=mix(col,uC3,smoothstep(0.35,0.9,n2)*0.8);',
    '  }',
    '  col*=1.0-0.35*smoothstep(0.35,1.05,length(q));',
    '  col+=(hash(gl_FragCoord.xy+fract(t)*vec2(53.0,17.0))-0.5)*uGrain;',
    '  gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);',
    '}'
  ].join('\n');

  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function parseHex(str, fb) {
    var s = String(str || '').trim().replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return fb;
    return [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
  }
  function parseColors(raw) {
    var parts = String(raw || '').split(/[\s,;]+/).filter(Boolean);
    var fbs = [[1, 0.3, 0.18], [0.49, 0.23, 0.93], [0.05, 0.65, 0.91]];
    var out = [];
    for (var i = 0; i < 3; i++) out.push(parseHex(parts[i], fbs[i]));
    return out;
  }
  var KINDS = { aurora: 0, mesh: 1, waves: 2, grid: 3, plasma: 4, spotlight: 5, liquid: 6, noise: 6 };
  function kindIndex(name) {
    var k = String(name || '').trim().toLowerCase();
    return KINDS[k] === undefined ? 0 : KINDS[k];
  }
  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { try { gl.deleteShader(sh); } catch (e) {} return null; }
    return sh;
  }
  function createGL(canvas) {
    var opts = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
    try { return canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts) || null; } catch (e) { return null; }
  }
  function initOne(root) {
    if (root.getAttribute('data-mk-ready')) return;
    root.setAttribute('data-mk-ready', '1');
    var canvas = root.querySelector('canvas.mk-sh-canvas');
    if (!canvas) return;
    var gl = createGL(canvas);
    if (!gl) { root.classList.add('is-fallback'); return; }
    var vs = compile(gl, gl.VERTEX_SHADER, VERT);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    var prog = gl.createProgram();
    if (!vs || !fs || !prog) { root.classList.add('is-fallback'); return; }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { root.classList.add('is-fallback'); return; }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var uRes = gl.getUniformLocation(prog, 'uRes');
    var uTime = gl.getUniformLocation(prog, 'uTime');
    var uC1 = gl.getUniformLocation(prog, 'uC1');
    var uC2 = gl.getUniformLocation(prog, 'uC2');
    var uC3 = gl.getUniformLocation(prog, 'uC3');
    var uMouse = gl.getUniformLocation(prog, 'uMouse');
    var uKind = gl.getUniformLocation(prog, 'uKind');
    var uGrain = gl.getUniformLocation(prog, 'uGrain');
    var colors = parseColors(root.getAttribute('data-mk-sh-colors'));
    var kind = kindIndex(root.getAttribute('data-mk-sh-kind'));
    var speed = Number(root.getAttribute('data-mk-sh-speed'));
    if (!isFinite(speed) || speed <= 0) speed = 0.6;
    var grain = Number(root.getAttribute('data-mk-sh-grain'));
    if (!isFinite(grain)) grain = 0.12;
    var interactive = root.getAttribute('data-mk-sh-interactive') !== '0';
    var reduced = false;
    try { reduced = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var w = 1, h = 1, dpr = Math.min(W.devicePixelRatio || 1, 1.5);
    function resize() {
      var r = canvas.getBoundingClientRect();
      var cw = Math.max(1, Math.round(r.width));
      var ch = Math.max(1, Math.round(r.height));
      var nw = Math.max(1, Math.round(cw * dpr));
      var nh = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== nw || canvas.height !== nh) {
        canvas.width = nw;
        canvas.height = nh;
        gl.viewport(0, 0, nw, nh);
      }
      w = cw;
      h = ch;
    }
    var mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
    var visible = true;
    var raf = 0;
    var destroyed = false;
    var start = 0;
    function draw(t) {
      if (destroyed) return;
      resize();
      var asp = w / Math.max(h, 1);
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uTime, t);
      gl.uniform3fv(uC1, colors[0]);
      gl.uniform3fv(uC2, colors[1]);
      gl.uniform3fv(uC3, colors[2]);
      gl.uniform2f(uMouse, (mouse.x - 0.5) * asp, mouse.y - 0.5);
      gl.uniform1f(uKind, kind);
      gl.uniform1f(uGrain, grain);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function frame(now) {
      raf = 0;
      if (destroyed || !visible) return;
      if (!start) start = now;
      var t = ((now - start) / 1000) * speed + 1.7;
      if (interactive) {
        mouse.x += (mouse.tx - mouse.x) * 0.09;
        mouse.y += (mouse.ty - mouse.y) * 0.09;
      }
      draw(t);
      if (!reduced) raf = W.requestAnimationFrame(frame);
    }
    function kick() {
      if (destroyed || !visible) return;
      if (reduced) { draw(1.7); return; }
      if (!raf) raf = W.requestAnimationFrame(frame);
    }
    resize();
    draw(1.7);
    canvas.addEventListener('webglcontextlost', function (e) {
      try { e.preventDefault(); } catch (err) {}
      destroyed = true;
      root.classList.add('is-fallback');
    });
    if (reduced) return;
    if (interactive) {
      root.addEventListener('pointermove', function (e) {
        var r = root.getBoundingClientRect();
        if (!r.width || !r.height) return;
        mouse.tx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        mouse.ty = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
      }, { passive: true });
      root.addEventListener('pointerleave', function () { mouse.tx = 0.5; mouse.ty = 0.5; }, { passive: true });
    }
    if (W.IntersectionObserver) {
      try {
        var io = new W.IntersectionObserver(function (ents) {
          for (var i = 0; i < ents.length; i++) visible = ents[i].isIntersecting;
          if (visible) kick();
        }, { rootMargin: '120px' });
        io.observe(root);
      } catch (e) { visible = true; kick(); }
    } else kick();
    if (W.ResizeObserver) {
      try { new W.ResizeObserver(function () { resize(); if (reduced) draw(1.7); else kick(); }).observe(canvas); } catch (e) {}
    }
    doc.addEventListener('visibilitychange', function () {
      if (!doc.hidden) kick();
    });
    kick();
  }
  function scan() {
    each('[data-mk-shader]', doc, initOne);
  }
  W.__mkShaders = { scan: scan };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
`;
