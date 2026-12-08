// Photo-restoration detectors (damage masks). Both return Uint8Array(width*height): 1 = damaged.
(function () {
  const px = PV.px;
  // ---- wide dark tears / folds (works on a reduced copy, result scaled back) ----
  function darkCore(img){
  const w=img.width,h=img.height,D=img.data,N=w*h,md=Math.max(w,h);
  const g=new Float32Array(N);
  for(let i=0;i<N;i++)g[i]=0.299*D[i*4]+0.587*D[i*4+1]+0.114*D[i*4+2];
  // box blur via integral image for local mean
  function boxMean(src,r){const out=new Float32Array(N),I=new Float64Array((w+1)*(h+1));
   for(let y=0;y<h;y++){let s=0;for(let x=0;x<w;x++){s+=src[y*w+x];I[(y+1)*(w+1)+x+1]=I[y*(w+1)+x+1]+s;}}
   for(let y=0;y<h;y++){const y0=Math.max(0,y-r),y1=Math.min(h,y+r+1);for(let x=0;x<w;x++){const x0=Math.max(0,x-r),x1=Math.min(w,x+r+1);
    out[y*w+x]=(I[y1*(w+1)+x1]-I[y0*(w+1)+x1]-I[y1*(w+1)+x0]+I[y0*(w+1)+x0])/((x1-x0)*(y1-y0));}}return out;}
  const R=Math.max(8,Math.round(md*0.05));
  const lm=boxMean(g,R);
  const bgm=new Uint8Array(N);{const stk=[];const push=p=>{if(!bgm[p]&&g[p]<40){bgm[p]=1;stk.push(p);}};
  for(let x=0;x<w;x++){push(x);push((h-1)*w+x);}for(let y=0;y<h;y++){push(y*w);push(y*w+w-1);}
  while(stk.length){const p=stk.pop(),x=p%w,y=(p/w)|0;if(x>0)push(p-1);if(x<w-1)push(p+1);if(y>0)push(p-w);if(y<h-1)push(p+w);}}
  function er0(src,r){const t=new Float32Array(N),o=new Float32Array(N);
   for(let y=0;y<h;y++){for(let x=0;x<w;x++){let v=1;const a=x-r,b=x+r;for(let k=a;k<=b;k++){if(k<0||k>=w||!src[y*w+k]){v=0;break;}}t[y*w+x]=v;}}
   for(let x=0;x<w;x++){for(let y=0;y<h;y++){let v=1;const a=y-r,b=y+r;for(let k=a;k<=b;k++){if(k<0||k>=h||!t[k*w+x]){v=0;break;}}o[y*w+x]=v;}}return o;}
  const ro2=Math.max(4,Math.round(md*0.02));
  const bgf=new Float32Array(N);for(let i=0;i<N;i++)bgf[i]=bgm[i];
  const bgd=gm0(gm0(er0(bgf,ro2),ro2+Math.round(md*0.02)),0);
  function gmB(m,r){const f=new Float32Array(N);for(let i=0;i<N;i++)f[i]=m[i];const a=gm0(f,r);return a;}
  function gm0(src,r){const t=new Float32Array(N),o=new Float32Array(N);
   for(let y=0;y<h;y++){for(let x=0;x<w;x++){let v=0;const a=Math.max(0,x-r),b=Math.min(w-1,x+r);for(let k=a;k<=b;k++)if(src[y*w+k]){v=1;break;}t[y*w+x]=v;}}
   for(let x=0;x<w;x++){for(let y=0;y<h;y++){let v=0;const a=Math.max(0,y-r),b=Math.min(h-1,y+r);for(let k=a;k<=b;k++)if(t[k*w+x]){v=1;break;}o[y*w+x]=v;}}return o;}
  const dark=new Uint8Array(N);
  function gm(src,r,mx){const t=new Float32Array(N),o=new Float32Array(N);
   for(let y=0;y<h;y++){for(let x=0;x<w;x++){let v=mx?-1:999;const a=Math.max(0,x-r),b=Math.min(w-1,x+r);for(let k=a;k<=b;k++){const q=src[y*w+k];if(mx?q>v:q<v)v=q;}t[y*w+x]=v;}}
   for(let x=0;x<w;x++){for(let y=0;y<h;y++){let v=mx?-1:999;const a=Math.max(0,y-r),b=Math.min(h-1,y+r);for(let k=a;k<=b;k++){const q=t[k*w+x];if(mx?q>v:q<v)v=q;}o[y*w+x]=v;}}return o;}
  const BM=Math.round(md*0.05);const rc=Math.max(5,Math.round(md*0.028));
  const cl=gm(gm(g,rc,1),rc,0);
  for(let i=0;i<N;i++) dark[i]=(!bgd[i]&&(i%w)>=BM&&(i%w)<w-BM&&((i/w)|0)>=BM&&((i/w)|0)<h-BM&&cl[i]-g[i]>55 && g[i]<95 && g[i]<lm[i]*0.62)?1:0;
  // components
  const lab=new Int32Array(N),comps=[];let nl=0;const st=new Int32Array(N);
  const mg=Math.round(md*0.025);
  for(let s=0;s<N;s++){if(!dark[s]||lab[s])continue;nl++;let sp=0,n=0,x0=w,x1=0,y0=h,y1=0,sx=0;st[sp++]=s;lab[s]=nl;
   while(sp){const p=st[--sp];n++;const x=p%w,y=(p/w)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const q=yy*w+xx;if(dark[q]&&!lab[q]){lab[q]=nl;st[sp++]=q;}}}
   comps.push({id:nl,n,x0,x1,y0,y1});}
  const keep=new Uint8Array(nl+1);
  for(const c of comps){const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1,diag=Math.hypot(bw,bh);
   c.diag=diag;c.fill=c.n/(bw*bh);c.rim=-1;
   if(diag<md*0.2||c.n<diag*3)continue;
   // bright rim fraction
   let tot=0,br=0,sum=0,cnt=0;
   for(let y=c.y0;y<=c.y1;y+=2)for(let x=c.x0;x<=c.x1;x+=2){const p=y*w+x;if(lab[p]===c.id){sum+=g[p];cnt++;}}
   const mean=sum/Math.max(1,cnt);const rr=Math.max(4,Math.round(md*0.012));
   for(let y=Math.max(0,c.y0-rr);y<=Math.min(h-1,c.y1+rr);y+=2)for(let x=Math.max(0,c.x0-rr);x<=Math.min(w-1,c.x1+rr);x+=2){const p=y*w+x;if(lab[p]===c.id){
     let mx=0;for(const [dx,dy] of [[rr,0],[-rr,0],[0,rr],[0,-rr]]){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;if(g[yy*w+xx]>mx)mx=g[yy*w+xx];}
     tot++;if(mx>mean+70)br++;}}
   c.rim=tot?br/tot:0;
   if((c.rim>0.5&&c.fill<0.65&&diag>md*0.45)||(c.rim>0.8&&c.fill<0.5)) keep[c.id]=1;}
  const out=new Uint8Array(N);
  for(let i=0;i<N;i++)if(lab[i]&&keep[lab[i]])out[i]=1;
  // extend kept tear along looser dark pixels (geodesic, limited), incl. into border margin
  const loose=new Uint8Array(N);
  for(let i=0;i<N;i++) loose[i]=(!bgd[i]&&cl[i]-g[i]>38&&g[i]<115&&g[i]<lm[i]*0.75)?1:0;
  {const maxD=Math.round(md*0.12);const dist=new Int16Array(N).fill(-1);let fr=[];
   for(let i=0;i<N;i++)if(out[i]){dist[i]=0;fr.push(i);}
   for(let d=1;d<=maxD&&fr.length;d++){const nf=[];for(const p of fr){const x=p%w,y=(p/w)|0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const q=yy*w+xx;if(dist[q]<0&&loose[q]){dist[q]=d;out[q]=1;nf.push(q);}}}
    fr=nf;}}
  // grow 3px
  let cur=out;for(let k=0;k<4;k++){const nx=cur.slice();for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const p=y*w+x;if(!cur[p]&&(cur[p-1]||cur[p+1]||cur[p-w]||cur[p+w]))nx[p]=1;}cur=nx;}
  return cur;}
  
  function whiteCore(img, sens, face, wide) {
    const W = img.width, H = img.height, sc = Math.min(1, 1100 / Math.max(W, H)), w = Math.max(8, Math.round(W * sc)), h = Math.max(8, Math.round(H * sc));
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(W - 1, Math.floor((x + 0.5) / sc)), sy = Math.min(H - 1, Math.floor((y + 0.5) / sc)), i = (sy * W + sx) * 4;
      g[y * w + x] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    }
    const md = Math.max(w, h), r = Math.max(wide ? 4 : 2, Math.round(md * (wide ? 0.011 : 0.0028)));
    const pass = (a, max) => {
      const t1 = new Float32Array(a.length), o = new Float32Array(a.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = a[y * w + x]; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { const v = a[y * w + xx]; if (max ? v > m : v < m) m = v; } } t1[y * w + x] = m; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = t1[y * w + x]; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { const v = t1[yy * w + x]; if (max ? v > m : v < m) m = v; } } o[y * w + x] = m; }
      return o;
    };
    const open = pass(pass(g, false), true);
    const th = new Float32Array(w * h); for (let p = 0; p < th.length; p++) th[p] = g[p] - open[p];
    const lo = wide ? 40 - sens * 0.2 : 19 - sens * 0.12, hi = wide ? lo * 1.6 : lo * 1.9;
    // ignore the print edge next to the dark scanner background
    const dk = new Uint8Array(w * h), bgm = new Uint8Array(w * h), q0 = [];
    for (let p = 0; p < dk.length; p++) if (g[p] < 40) dk[p] = 1;
    for (let x = 0; x < w; x++) { q0.push(x, (h - 1) * w + x); } for (let y = 0; y < h; y++) { q0.push(y * w, y * w + w - 1); }
    while (q0.length) { const p = q0.pop(); if (!dk[p] || bgm[p]) continue; bgm[p] = 1; const x = p % w, y = (p / w) | 0; if (x > 0) q0.push(p - 1); if (x < w - 1) q0.push(p + 1); if (y > 0) q0.push(p - w); if (y < h - 1) q0.push(p + w); }
    let dd = bgm; for (let it = 0; it < Math.round(md * 0.012); it++) { const nx = new Uint8Array(dd); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!dd[p] && (dd[p - 1] || dd[p + 1] || dd[p - w] || dd[p + w])) nx[p] = 1; } dd = nx; }
    const cand = new Uint8Array(w * h), strong = new Uint8Array(w * h);
    for (let p = 0; p < th.length; p++) { if (dd[p]) continue; if (wide && g[p] <= 150) continue; if (th[p] > lo) cand[p] = 1; if (th[p] > hi) strong[p] = 1; }
    const lab = new Uint8Array(w * h), keep = new Uint8Array(w * h), st = [];
    const minLen = md * (wide ? 0.05 : 0.03);
    for (let p0 = 0; p0 < cand.length; p0++) {
      if (!cand[p0] || lab[p0]) continue;
      const comp = []; let x0 = w, y0 = h, x1 = 0, y1 = 0, hasStrong = false;
      lab[p0] = 1; st.push(p0);
      while (st.length) {
        const p = st.pop(); comp.push(p); if (strong[p]) hasStrong = true;
        const x = p % w, y = (p / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx; if (cand[q] && !lab[q]) { lab[q] = 1; st.push(q); }
        }
      }
      const ext = Math.hypot(x1 - x0 + 1, y1 - y0 + 1), n = comp.length;
      let inF = 0; if (face) { for (let k = 0; k < n; k += 3) { const q = comp[k], fx = Math.min(W - 1, Math.floor(((q % w) + 0.5) / sc)), fy = Math.min(H - 1, Math.floor((((q / w) | 0) + 0.5) / sc)); if (face[fy * W + fx]) inF++; } inF = inF / Math.ceil(n / 3); }
      if (hasStrong && ext >= (inF > 0.5 ? md * (wide ? 0.12 : 0.09) : minLen) && n <= ext * (2 * r + 3)) comp.forEach((p) => { keep[p] = 1; });
    }
    // grow 1-2 px
    let cur = keep;
    for (let it = 0; it < 2; it++) { const nx = new Uint8Array(cur); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!cur[p] && (cur[p - 1] || cur[p + 1] || cur[p - w] || cur[p + w])) nx[p] = 1; } cur = nx; }
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const sy = Math.min(h - 1, Math.floor(y * sc)); for (let x = 0; x < W; x++) if (cur[sy * w + Math.min(w - 1, Math.floor(x * sc))]) out[y * W + x] = 1; }
    return out;
  }
  
  px.darkTears = function (img) {
    const W = img.width, H = img.height, sc = Math.min(1, 1100 / Math.max(W, H)), w = Math.max(8, Math.round(W * sc)), h = Math.max(8, Math.round(H * sc));
    const sm = document.createElement('canvas'); sm.width = W; sm.height = H; sm.getContext('2d').putImageData(img, 0, 0);
    const s2 = document.createElement('canvas'); s2.width = w; s2.height = h; const g2 = s2.getContext('2d', { willReadFrequently: true }); g2.imageSmoothingQuality = 'high'; g2.drawImage(sm, 0, 0, w, h);
    const m = darkCore(g2.getImageData(0, 0, w, h)), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { const sy = Math.min(h - 1, Math.floor(y * sc)); for (let x = 0; x < W; x++) if (m[sy * w + Math.min(w - 1, Math.floor(x * sc))]) out[y * W + x] = 1; }
    return out;
  };
  // ---- thin bright cracks; `face` (optional Uint8Array W*H) makes the detector stricter inside faces (eyelids, brows) ----
  const edgeCut = (m, W, H) => { const mg = Math.round(Math.max(W, H) * 0.02); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < mg || y < mg || x >= W - mg || y >= H - mg) m[y * W + x] = 0; return m; }; // ignore the very edge of the scan
  px.whiteCracks = function (img, sens = 50, face = null) { return edgeCut(whiteCore(img, sens, face, false), img.width, img.height); };
  // wide light cracks / peeling lines (a larger scale of the same detector; bright pixels only)
  px.wideCracks = function (img, sens = 50, face = null) { return edgeCut(whiteCore(img, sens, face, true), img.width, img.height); };

  // ---- uneven light / shadows: lifts dark regions and tames bright ones using a large-scale luminance map ----
  px.autoLight = function (img, amount = 0.6) {
    const w = img.width, h = img.height, D = img.data, N = w * h, md = Math.max(w, h);
    const L = new Float32Array(N); let mean = 0;
    for (let i = 0; i < N; i++) { L[i] = 0.299 * D[i * 4] + 0.587 * D[i * 4 + 1] + 0.114 * D[i * 4 + 2]; mean += L[i]; }
    mean /= N;
    const r = Math.max(6, Math.round(md * 0.06)), I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += L[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const target = Math.max(95, Math.min(150, mean));
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        let gain = Math.pow(target / (m + 10), 0.55 * amount);
        gain = Math.max(0.8, Math.min(1.7, gain));
        const i = (y * w + x) * 4;
        D[i] = Math.min(255, D[i] * gain); D[i + 1] = Math.min(255, D[i + 1] * gain); D[i + 2] = Math.min(255, D[i + 2] * gain);
      }
    }
    return img;
  };
})();
