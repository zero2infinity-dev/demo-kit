// Runs in the recorded page (as an init script): the cursor, click ripples, highlights, chapter labels and title
// cards, drawn above the app and ignored by it. `theme` comes from the config.
export function overlay(theme) {
  if (window.top !== window || window.__demo) return;
  const css = `
    #demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
      filter: drop-shadow(0 1px 2px rgba(0,0,0,.55)); }
    .demo-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 34px; height: 34px;
      margin: -17px 0 0 -17px; border-radius: 50%; border: 2px solid rgba(255,255,255,.9);
      background: rgba(255,255,255,.18); animation: demo-ripple .45s ease-out forwards; }
    @keyframes demo-ripple { from { transform: scale(.3); opacity: 1 } to { transform: scale(1.3); opacity: 0 } }
    .demo-title { position: fixed; inset: 0; z-index: 2147483645; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 14px; background: ${theme.background}; color: ${theme.text};
      font-family: ${theme.font}; transition: opacity .6s ease; }
    .demo-title h1 { font-size: 64px; margin: 0; font-weight: 700; letter-spacing: -.01em; }
    .demo-title p { font-size: 24px; margin: 0; color: ${theme.muted}; }
    .demo-spot { position: fixed; z-index: 2147483643; pointer-events: none; border-radius: 10px;
      border: 3px solid ${theme.highlight}; box-shadow: 0 0 0 4000px rgba(0,0,0,.28); opacity: 0;
      transition: opacity .35s ease; }
    .demo-chapter { position: fixed; left: 28px; bottom: 28px; z-index: 2147483642; pointer-events: none;
      padding: 10px 18px; border-radius: 10px; background: rgba(18,18,18,.88); color: #fff;
      font: 600 18px/1.3 ${theme.font}; letter-spacing: .01em; border-left: 4px solid ${theme.accent};
      opacity: 0; transform: translateY(8px); transition: opacity .4s ease, transform .4s ease; }`;
  let pos = JSON.parse(sessionStorage.getItem("demo-cursor") || "null") ?? { x: innerWidth / 2, y: innerHeight * 0.6 };
  const el = () => document.getElementById("demo-cursor");
  const transform = (x, y) => `translate(${x - 3}px, ${y - 2}px)`; // the arrow's tip is at (3, 2)
  const later = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn)); // after the first paint
  function install() {
    if (el()) return;
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML = `<svg width="24" height="30" viewBox="0 0 24 30"><path d="M3 2 L3 23 L8.5 18 L12.2 26.5 L15.8 25 L12.2 16.8 L19.5 16.8 Z"
      fill="#fff" stroke="#151515" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(c);
    place(pos.x, pos.y);
  }
  // What scrolls: the page, when it does. Some apps (Streamlit, apps with a fixed header and sidebar) keep the
  // page still and scroll a pane instead: then the outermost pane around `el`, or without `el` the largest one.
  function scroller(el) {
    const page = document.scrollingElement;
    if (page.scrollHeight > page.clientHeight + 1) return page;
    const scrolls = (e) => /(auto|scroll|overlay)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1;
    let found = null;
    if (el) {
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (scrolls(e)) found = e;
    } else {
      let area = 0;
      for (const e of document.body.querySelectorAll("*")) {
        if (e.clientWidth * e.clientHeight > area && scrolls(e)) [found, area] = [e, e.clientWidth * e.clientHeight];
      }
    }
    return found ?? page;
  }
  function place(x, y) {
    pos = { x, y };
    sessionStorage.setItem("demo-cursor", JSON.stringify(pos));
    if (el()) el().style.transform = transform(x, y);
  }
  window.__demo = {
    install,
    place,
    move(x, y, ms) {
      install();
      const from = transform(pos.x, pos.y);
      place(x, y);
      el().animate([{ transform: from }, { transform: transform(x, y) }], { duration: ms, easing: "cubic-bezier(.45,.05,.25,1)" });
    },
    cursor(visible) {
      install();
      el().style.opacity = visible ? "1" : "0";
    },
    ripple() {
      const r = document.createElement("div");
      r.className = "demo-ripple";
      Object.assign(r.style, { left: `${pos.x}px`, top: `${pos.y}px` });
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 600);
    },
    spot(box, ms) {
      const s = document.createElement("div");
      s.className = "demo-spot";
      const pad = 8;
      Object.assign(s.style, { left: `${box.x - pad}px`, top: `${box.y - pad}px`, width: `${box.width + 2 * pad}px`,
        height: `${box.height + 2 * pad}px` });
      document.body.appendChild(s);
      later(() => (s.style.opacity = "1"));
      setTimeout(() => (s.style.opacity = "0"), ms);
      setTimeout(() => s.remove(), ms + 500);
    },
    chapter(text, ms) {
      document.querySelectorAll(".demo-chapter").forEach((e) => e.remove());
      const c = document.createElement("div");
      c.className = "demo-chapter";
      c.textContent = text;
      document.body.appendChild(c);
      later(() => Object.assign(c.style, { opacity: "1", transform: "none" }));
      setTimeout(() => Object.assign(c.style, { opacity: "0", transform: "translateY(8px)" }), ms);
      setTimeout(() => c.remove(), ms + 600);
    },
    title(heading, sub) {
      document.querySelectorAll(".demo-spot, .demo-chapter").forEach((e) => e.remove());
      const t = document.createElement("div");
      t.className = "demo-title";
      t.innerHTML = "<h1></h1><p></p>";
      t.querySelector("h1").textContent = heading;
      t.querySelector("p").textContent = sub ?? "";
      document.body.appendChild(t);
    },
    untitle() {
      document.querySelectorAll(".demo-title").forEach((t) => {
        t.style.opacity = "0";
        setTimeout(() => t.remove(), 700);
      });
    },
    // Smooth scroll so that `el` is `offset` pixels from the top of what scrolls it, or, without `el`, to
    // `offset` itself.
    scroll(el, offset, ms) {
      const box = scroller(el);
      const page = box === document.scrollingElement;
      const top = el ? el.getBoundingClientRect().top - (page ? 0 : box.getBoundingClientRect().top) + box.scrollTop - offset
        : offset;
      const start = box.scrollTop;
      const end = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
      const t0 = performance.now();
      return new Promise((done) => {
        const step = (t) => {
          const k = Math.min(1, (t - t0) / ms);
          const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
          box.scrollTop = start + (end - start) * e;
          if (k < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      });
    },
  };
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install);
}
