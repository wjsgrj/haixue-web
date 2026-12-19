/* 航海学 · 知识星图 — dependency-light, read-only SPA. */
"use strict";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const fmt = n => Number(n || 0).toLocaleString("zh-CN");
const noteHref = id => `#/note?p=${encodeURIComponent(id)}`;
const moduleHref = id => `#/module?m=${encodeURIComponent(id)}`;
const shortDate = s => String(s || "").slice(0, 10);
const stripMd = s => String(s || "").replace(/[*_`]/g, "").trim();
const PALETTE = ["#55d8d4", "#6fc0ff", "#8e9eff", "#c298ff", "#ff8eb6", "#ffa56e", "#ffd36d", "#8de4a8", "#79d8c1", "#9eb9ff", "#f0a681", "#d5b6ff"];
// The same SPA is shipped to a static host by scripts/export-static.js.
// In that mode every request is relative to the deployment directory so a
// GitHub Pages project site (/repository-name/) works without rewrites.
const STATIC_MODE = document.querySelector('meta[name="haixue-mode"]')?.content === "static";
function publicCdnBase() {
  return /\.github\.io$/i.test(location.hostname) ? (window.__HAIXUE_PUBLIC_CDN__ || "") : "";
}
function mediaUrl(rel) {
  if (STATIC_MODE) {
    const relative = (window.__HAIXUE_MEDIA__ || {})[rel] || "";
    // Public HTTPS mirror: content-addressed images are available through the
    // fast jsDelivr copy of the same public GitHub repository. Preview and
    // custom/self-hosted pages keep reading their own origin.
    return publicCdnBase() + relative;
  }
  return "/media?p=" + encodeURIComponent(rel);
}
const MODULE_META = {
  "00": { icon: "⌂", desc: "导航、学习路径与知识库使用说明。" },
  "01": { icon: "🧭", desc: "坐标、海图、罗经与航向航速的基础工具。" },
  "02": { icon: "🗺️", desc: "潮汐潮流、陆标与航迹推算、海图作业。" },
  "03": { icon: "🔭", desc: "天球坐标、天文钟与天文定位。" },
  "04": { icon: "📡", desc: "GNSS、雷达、ECDIS、AIS 与 VDR。" },
  "05": { icon: "⚙️", desc: "陀螺罗经、磁罗经、计程仪与测深仪。" },
  "06": { icon: "🌦️", desc: "大气、天气系统与海洋水文。" },
  "07": { icon: "⚖️", desc: "避碰规则、海上公约与航行安全法规。" },
  "08": { icon: "🗂️", desc: "公式速查、高频易错点与复习索引。" },
  "09": { icon: "🚢", desc: "船舶操纵、避碰规则、值班与 BRM。" },
  "10": { icon: "🔤", desc: "航海英语词汇、口语、GMDSS、公约与题库。" },
  "11": { icon: "🎌", desc: "国际信号旗、码组、灯光与旗语。" },
  "12": { icon: "📝", desc: "期末练习与综合复习题。" },
  "13": { icon: "🪢", desc: "值班水手业务、绳结与实操技能。" },
  "14": { icon: "📐", desc: "航线设计、海图改正与航迹绘算。" },
  "15": { icon: "🛟", desc: "基本安全、保安意识、救生艇筏与救助艇。" },
  "16": { icon: "💬", desc: "问答与观点辩论的校阅记录。" },
  "19": { icon: "⚓", desc: "船舶结构、适航性、货运题录、教材 OCR 与教学船模型。" },
  "21": { icon: "📖", desc: "按学科组织的专业概念：中文术语、英文对应与工程定义。" },
};
const state = {
  ov: null, rev: null, token: 0, cleanup: [], graph: null, vocab: null, terms: null,
  vocabUi: { mode: "cards", q: "", index: 0, revealed: false },
  termsQ: "", knownOnlineClass: false, lastEventAt: null,
};
let staticSearchLoading = null;

function setView(html) { $("#main").innerHTML = html; }
function loading(label = "正在展开知识星图…") { setView(`<div class="view"><div class="loading-state">${esc(label)}</div></div>`); }
function emptyState(title, sub = "") { return `<div class="empty-state"><div style="font-size:27px;margin-bottom:8px">✧</div><b>${esc(title)}</b>${sub ? `<div style="margin-top:6px;font-size:12px">${esc(sub)}</div>` : ""}</div>`; }
async function fetchJson(url) {
  let target = url;
  if (STATIC_MODE) {
    if (url.startsWith("/api/search?q=")) return staticSearch(decodeURIComponent(url.slice("/api/search?q=".length)));
    if (url === "/api/overview") target = "data/overview.json";
    else if (url === "/api/graph") target = "data/graph.json";
    else if (url === "/api/vocab") target = "data/vocab.json";
    else if (url === "/api/terms") target = "data/terms.json";
    else if (url.startsWith("/api/doc?p=")) {
      const id = decodeURIComponent(url.slice("/api/doc?p=".length));
      if (!state.docMap) state.docMap = (await fetchJson("data/doc-map.json")).docs;
      if (!state.docMap[id]) { const err = new Error("这篇笔记不在当前静态快照中"); err.status = 404; throw err; }
      target = "data/docs/" + state.docMap[id] + ".json";
    } else if (url.startsWith("/api/")) throw new Error("静态快照中不存在此接口");
  }
  const res = await fetch(target, { headers: { "Accept": "application/json" } });
  let data = null; try { data = await res.json(); } catch (_) {}
  if (!res.ok) { const err = new Error(data?.error || `HTTP ${res.status}`); err.status = res.status; throw err; }
  return data;
}
// Search runs fully in the browser against a compact exported index. The
// ranking mirrors VaultLibrary.search so local and cloud results agree.
async function loadStaticSearchIndex() {
  if (state.searchIndex) return state.searchIndex;
  if (!staticSearchLoading) {
    staticSearchLoading = (async () => {
      const manifest = await fetchJson("data/search/manifest.json");
      // Small parallel gzip shards cut the corpus transfer by more than half.
      // Some static hosts transparently decode gzip; others deliver raw bytes.
      const fetchPart = async part => {
        const res = await fetch("data/search/" + part);
        if (!res.ok) throw new Error("HTTP " + res.status);
        if (/gzip/i.test(res.headers.get("content-encoding") || "")) return res.json();
        if (typeof DecompressionStream !== "function") throw new Error("当前浏览器不支持解压，请升级浏览器后重试");
        return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json();
      };
      const publicCdn = /\.github\.io$/i.test(location.hostname) && manifest.cdnBase;
      // A slow origin can serialize large responses. The content-addressed
      // shards use jsDelivr on the public Pages host; local and custom hosts
      // continue to use their own origin. Any CDN failure falls back to Pages.
      const fetchPublicPart = async part => {
        try {
          const res = await fetch(manifest.cdnBase + part, { signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(18000) : undefined });
          if (!res.ok) throw new Error("HTTP " + res.status);
          if (/gzip/i.test(res.headers.get("content-encoding") || "")) return res.json();
          if (typeof DecompressionStream !== "function") throw new Error("当前浏览器不支持解压，请升级浏览器后重试");
          return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json();
        } catch (error) {
          return fetchPart(part);
        }
      };
      const chunks = await Promise.all(manifest.parts.map(publicCdn ? fetchPublicPart : fetchPart));
      const rows = chunks.flat().sort((a, b) => a.order - b.order);
      if (rows.length !== manifest.records) throw new Error("检索索引分片数量不一致，请刷新重试");
      for (const d of rows) { d.search = `${d.title} ${d.aliases.join(" ")} ${d.tags.join(" ")} ${d.plain}`.toLowerCase(); delete d.order; }
      state.searchIndex = rows;
      return rows;
    })();
    staticSearchLoading.catch(() => { staticSearchLoading = null; });
  }
  return staticSearchLoading;
}
async function staticSearch(q) {
  const query = String(q || "").trim().slice(0, 120);
  if (!query) return { query, count: 0, ms: 0, results: [] };
  const t0 = performance.now();
  const index = await loadStaticSearchIndex();
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = [];
  for (const d of index) {
    const title = d.title.toLowerCase(), tags = d.tags.join(" ").toLowerCase(), plain = d.plain.toLowerCase();
    if (!terms.every(t => d.search.includes(t))) continue;
    let score = 0;
    for (const t of terms) {
      if (title === t) score += 95; else if (title.startsWith(t)) score += 55; else if (title.includes(t)) score += 36;
      if (d.aliases.some(a => a.toLowerCase().includes(t))) score += 18;
      if (tags.includes(t)) score += 12;
      score += Math.min(plain.split(t).length - 1, 12) * 2;
    }
    if (d.id === "00-首页/首页.md") score -= 15;
    let at = plain.indexOf(terms[0]); if (at < 0) at = 0;
    const start = Math.max(0, at - 46);
    const snippet = (start > 0 ? "…" : "") + d.plain.slice(start, start + 170) + (start + 170 < d.plain.length ? "…" : "");
    results.push({ id: d.id, title: d.title, module: d.module, tags: d.tags.slice(0, 4), updated: d.updated, snippet, score });
  }
  results.sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated));
  return { query, count: Math.min(results.length, 60), ms: performance.now() - t0, results: results.slice(0, 60) };
}
function moduleInfo(id) {
  const m = state.ov?.modules.find(x => x.id === id);
  if (!m) return { id, num: id.slice(0, 2), name: id.replace(/^\d+-/, ""), count: 0, color: "#7899aa", icon: "✦", desc: "" };
  const meta = MODULE_META[m.num] || { icon: "✦", desc: "知识库笔记合集。" };
  const idx = state.ov.modules.filter(x => x.num !== "00").findIndex(x => x.id === id);
  return { ...m, ...meta, color: PALETTE[(idx + PALETTE.length) % PALETTE.length] };
}
function moduleName(id) { return state.ov?.modules.find(x => x.id === id)?.name || id.replace(/^\d+-/, ""); }
function tagHtml(tags, max = 99) { return (tags || []).slice(0, max).map(t => `<span class="tag">#${esc(t)}</span>`).join(""); }
function tagCloud(entries) { return (entries || []).map(([tag, count], i) => `<a class="tag" href="#/search?q=${encodeURIComponent(tag)}" title="${count} 篇相关笔记">#${esc(tag)} <span style="opacity:.55">${count}</span></a>`).join(""); }
function toast(message, warn = false) {
  const el = document.createElement("div"); el.className = `toast${warn ? " warn" : ""}`;
  el.innerHTML = `<span class="ti">${warn ? "◇" : "✦"}</span><span>${esc(message)}</span>`; $("#toasts").appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateY(8px)"; el.style.transition = ".25s"; setTimeout(() => el.remove(), 280); }, 4300);
}

async function ensureOverview(force = false) {
  if (!state.ov || force) {
    state.ov = await fetchJson("/api/overview"); state.rev = state.ov.revision;
    const side = $("#sidebar");
    // Keep the two fixed top links, append the module list from the index.
    $("#module-nav").innerHTML = state.ov.modules.map(m => {
      const info = moduleInfo(m.id);
      return `<a class="module-link" href="${moduleHref(m.id)}" data-module="${esc(m.id)}"><span class="module-dot" style="--dot:${info.color}"></span>${esc(m.name)}<span class="count">${m.count}</span></a>`;
    }).join("");
  }
  return state.ov;
}
function setActiveNav(path) {
  const key = path === "/" ? "home" : path === "/graph" ? "graph" : path === "/vocab" ? "vocab" : path === "/terms" ? "terms" : path === "/search" ? "search" : "";
  $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === key));
  $$("#sidebar [data-module]").forEach(a => a.classList.toggle("active", false));
}

/* ───────────────────────────── Home ───────────────────────────── */
async function showHome(ctx) {
  loading(); const ov = await ensureOverview(); if (!ctx.alive()) return; const s = ov.stats;
  document.title = "航海学 · 知识星图";
  const modelImage = mediaUrl("19-船舶结构与货运/08-教学船3D模型/assets/preview_exterior.png");
  const z02Image = mediaUrl("15-四小证/Z02附件/部分封闭式救生艇.jpg");
  const courses = [
    { href: "#/vocab", icon: "Aa", title: "航海英语 · 单词分课", desc: "《船舶结构与货运》第一、二章 283 个英文词项，附 16 个缩写代号与 7 个计量单位。", foot: `${ov.special.vocabCount} 词项 · 支持翻转记忆`, color: "#6fc0ff" },
    { href: "#/terms", icon: "§", title: "专业术语 · 学科课", desc: "把“这个词在专业上是什么、在哪里、干什么”讲清：中文术语 ✕ 教材英文 ✕ 定义 ✕ 原文页码。", foot: `${ov.special.termsCount} 条术语 · 按知识顺序`, color: "#c298ff" },
    { href: "#/graph", icon: "✺", title: "知识图谱 · 星图漫游", desc: "每一颗星是一篇笔记，连线是知识之间的引用。按颜色成团，沿连线从一个概念航向另一个概念。", foot: `${s.notes} 篇笔记 · ${s.connections} 条知识连线`, color: "#ffd36d" },
    { href: noteHref("15-四小证/13-Z02精通救生艇筏和救助艇题库总览.md"), icon: "🛟", title: "四小证 · Z02 救生艇筏", desc: "两批刷题截图合成同一门课程，124 道题逐题保留原 App 标注、解析、OCR 清稿与权威核验。", foot: "124 题 · 图片与核验台账", color: "#ffa56e", img: z02Image },
  ];
  setView(`<div class="view home-view">
    <section class="hero">
      <div class="hero-copy">
        <div class="hero-badge"><span class="b">✦</span> 航海学知识库 · 公网只读镜像</div>
        <h1>让知识连成<br><span class="grad">一片可航行的星图</span></h1>
        <p class="lead">从《航海学》基础到船舶操纵、航海英语与四小证。把 Obsidian 中散落的笔记、图谱、术语和 OCR 校阅稿，整理成一张可以搜索、可以漫游、可以随手查阅的数字海图。</p>
        <form class="hero-search" id="hero-search" role="search"><span class="s-ico">⌕</span><input id="hero-q" type="search" placeholder="搜索：舭龙骨、SOLAS、Z02、主尺度……" aria-label="全文搜索知识库" autocomplete="off"><button class="btn primary" type="submit">探索知识</button></form>
        <div class="hero-actions"><a class="btn ghost" href="${noteHref("00-首页/首页.md")}">◈ 打开知识库首页</a><a class="btn ghost" href="#/graph">✺ 进入知识图谱</a></div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="orbit"></div><div class="orbit orbit-2"></div>
        <a class="model-window" href="${noteHref("19-船舶结构与货运/08-教学船3D模型/00-教学船3D模型总览.md")}" aria-label="查看 Blender 教学船模型">
          <img src="${modelImage}" alt="教学船 HAIXUE 01 整船渲染图">
          <div class="model-caption"><div><b>HAIXUE 01 · 教学船</b><small>BLENDER 3D / 船体与骨架剖视</small></div><span class="go">↗</span></div>
        </a>
      </div>
    </section>
    <div class="metrics">
      <div class="metric" style="--mc:var(--cyan)"><div class="num">${fmt(s.notes)}<small>篇</small></div><div class="label"><span class="mi">◈</span>公开笔记</div></div>
      <div class="metric" style="--mc:var(--sky)"><div class="num">${fmt(s.connections)}<small>条</small></div><div class="label"><span class="mi">✺</span>知识连线</div></div>
      <div class="metric" style="--mc:var(--rose)"><div class="num">${fmt(ov.special.vocabCount)}<small>+</small></div><div class="label"><span class="mi">Aa</span>英语词卡</div></div>
      <div class="metric" style="--mc:var(--gold)"><div class="num">${fmt(ov.special.termsCount)}<small>条</small></div><div class="label"><span class="mi">§</span>专业术语</div></div>
      <div class="metric" style="--mc:var(--mint)"><div class="num">${fmt(s.attachments)}<small>个</small></div><div class="label"><span class="mi">▣</span>图片与模型</div></div>
    </div>
    <div class="home-grid">
      <div>
        <section class="section" style="margin-top:0">
          <div class="section-head"><div><h2><span class="star">✦</span>从这里启航</h2><p>按你的学习任务，直接跳到最有用的入口。</p></div></div>
          <div class="course-grid">${courses.map(c => `<a class="course" style="--cc:${c.color}" href="${c.href}"><div class="course-icon">${c.img ? `<img src="${c.img}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:10px">` : esc(c.icon)}</div><div class="course-body"><h3>${esc(c.title)}</h3><p>${esc(c.desc)}</p><div class="course-foot">${esc(c.foot)}<span class="arr">→</span></div></div></a>`).join("")}</div>
        </section>
        <section class="section">
          <div class="section-head"><div><h2><span class="star">❖</span>知识领域</h2><p>按学科组织的 ${ov.modules.filter(m => m.num !== "00").length} 个模块，保留原有编号。</p></div><a class="more" href="#/graph">在图谱中查看全部 →</a></div>
          <div class="modules-grid">${ov.modules.filter(m => m.num !== "00").map(m => { const i = moduleInfo(m.id); return `<a class="mod-card" style="--mc:${i.color}" href="${moduleHref(m.id)}"><span class="mi">${i.icon}</span><span class="mname">${esc(m.name)}</span><span class="mcount">${m.count}</span></a>`; }).join("")}</div>
        </section>
        <div class="study-note">这份站点由知识库文件自动投影：正文中的 <b style="color:var(--coral)">OCR待核</b>、来源等级、答案核验状态都保留。遇到公式、数字或结论，请顺着文中的 PDF 页码回到原书。</div>
      </div>
      <aside>
        <div class="recent-panel">
          <div class="recent-title"><span class="live-dot"></span>最近更新</div>
          ${ov.recent.map(d => { const mi = moduleInfo(d.module); return `<a class="recent-item" href="${noteHref(d.id)}"><div class="rt">${esc(d.title)}</div><div class="rm"><span style="color:${mi.color}">●</span>${esc(mi.name)}<span class="dot-sep"></span>${shortDate(d.updated)}</div></a>`; }).join("")}
        </div>
        <div class="aside-box" style="margin-top:12px">
          <h4>热门标签</h4><div class="tag-cloud" style="margin-top:3px">${tagCloud(ov.tags.slice(0, 14))}</div>
        </div>
        <div class="aside-box" style="margin-top:12px">
          <h4>学习路线</h4>
          <div style="font-size:11.5px;color:var(--muted);line-height:1.95">① 基础工具 <span class="faint">→</span> ② 地文 / 天文 / 电子定位<br>③ 操纵避碰与值班 <span class="faint">→</span> ④ 英语与信号<br>⑤ 货运结构 <span class="faint">→</span> ⑥ 四小证与实操</div>
        </div>
      </aside>
    </div>
    <footer class="footnote"><span>内容索引生成于 ${esc(new Date(ov.generatedAt).toLocaleString("zh-CN"))} · 构建 ${ov.buildMs} ms</span><span>Obsidian 唯一源头 <span class="heart">♥</span> 公网只读展示</span></footer>
  </div>`);
  $("#hero-search").addEventListener("submit", e => { e.preventDefault(); const q = $("#hero-q").value.trim(); if (q) location.hash = "#/search?q=" + encodeURIComponent(q); });
}

/* ───────────────────────────── Module ─────────────────────────── */
async function showModule(ctx) {
  loading(); const ov = await ensureOverview(); if (!ctx.alive()) return;
  const id = ctx.params.get("m") || ""; const m = ov.modules.find(x => x.id === id);
  if (!m) { setView(`<div class="view page-head"><h1>未找到这个知识模块</h1><p class="desc">它可能属于不公开的周报、错题账本、测试或模板目录，或者已经更名。</p><p><a class="btn soft" href="#/">返回星图首页</a></p></div>`); return; }
  const info = moduleInfo(id); document.title = `${info.name} · 航海学知识星图`;
  setView(`<div class="view" style="--mc:${info.color}">
    <header class="module-header">
      <div class="crumbs"><a href="#/">星图首页</a><span class="breadcrumb-sep">/</span><span>${esc(m.num)} · ${esc(m.name)}</span></div>
      <div class="title-line"><div class="module-icon">${info.icon}</div><h1>${esc(m.name)}</h1></div>
      <p class="module-desc">${esc(info.desc)}</p>
      <div class="module-stats"><span><b>${m.count}</b> 篇笔记</span><span><b>${fmt(m.chars)}</b> 字符可检索</span><span>最近维护 <b>${shortDate(m.updated)}</b></span></div>
      <div class="module-tags tag-strip">${m.tags.map(([t, n]) => `<span class="tag">#${esc(t)} · ${n}</span>`).join("")}</div>
    </header>
    <div class="module-filter"><input id="module-filter" type="search" placeholder="在本模块的 ${m.count} 篇笔记中筛选…" aria-label="筛选本模块笔记"><span class="mf-count" id="mf-count">显示 ${m.count} 篇</span></div>
    <div class="doc-list" id="module-docs">${m.docs.map((d, i) => `<a class="doc-row" style="--mc:${info.color}" href="${noteHref(d.id)}" data-search="${esc((d.title + " " + d.excerpt + " " + d.tags.join(" ")).toLowerCase())}"><div class="doc-index">${String(i + 1).padStart(2, "0")}</div><div><h3>${esc(d.title)}</h3><div class="excerpt">${esc(d.excerpt)}</div><div class="mini-tags">${tagHtml(d.tags, 4)}</div></div><div class="doc-meta">${d.words ? fmt(d.words) + " 字符" : ""}${d.status ? `<span class="status-badge">${esc(d.status)}</span>` : ""}</div></a>`).join("")}</div>
    <div id="module-empty"></div>
    <footer class="footnote"><span>本页来自 Obsidian 模块 <b>${esc(m.id)}</b></span><span><a href="#/graph" style="color:var(--cyan)">在知识图谱中查看 →</a></span></footer>
  </div>`);
  const filter = $("#module-filter");
  filter.addEventListener("input", () => { const q = filter.value.trim().toLowerCase(); let shown = 0; $$("#module-docs .doc-row").forEach(el => { const ok = !q || el.dataset.search.includes(q); el.style.display = ok ? "" : "none"; if (ok) shown++; }); $("#mf-count").textContent = `显示 ${shown} 篇`; $("#module-empty").innerHTML = shown ? "" : emptyState("没有匹配的笔记", "试试减少关键词或清空筛选。"); });
}

/* ───────────────────────────── Search ─────────────────────────── */
function markText(text, query) {
  const tokens = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!tokens.length) return esc(text);
  const re = new RegExp(tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
  const safe = esc(text); return safe.replace(re, m => `<mark>${m}</mark>`);
}
async function showSearch(ctx) {
  const q = (ctx.params.get("q") || "").trim(); document.title = `${q ? q + " · " : ""}全文检索 · 航海学知识星图`;
  await ensureOverview();
  setView(`<div class="view search-page">
    <div class="eyebrow">Deep Search</div><div class="page-head" style="padding-top:0"><h1>在整片知识海上搜索</h1><p class="desc">同时检索标题、别名、标签与笔记正文。多个词用空格分开表示同时满足；支持中文术语、英文词项和船名缩写。</p></div>
    <form class="search-big" id="search-form"><span class="muted" style="font-size:21px">⌕</span><input id="search-q" type="search" value="${esc(q)}" placeholder="输入关键词，例如：舭龙骨、SART、checked、舱壁" autofocus><button class="btn primary" type="submit">检索</button></form>
    <div class="suggestions" id="search-suggest">试试：<button data-q="舭龙骨">舭龙骨</button><button data-q="双层底">双层底</button><button data-q="SOLAS">SOLAS</button><button data-q="原油洗舱">原油洗舱</button><button data-q="稳性">稳性</button><button data-q="SART">SART</button></div>
    <div id="search-results">${q ? '<div class="loading-state">正在逐篇检索正文…</div>' : emptyState("输入词语，开始检索", "例如：双层底、上甲板、SART、气胀式救生筏……")}</div>
  </div>`);
  const input = $("#search-q"); $("#search-form").addEventListener("submit", e => { e.preventDefault(); const nq = input.value.trim(); location.hash = nq ? "#/search?q=" + encodeURIComponent(nq) : "#/search"; });
  $$("#search-suggest button").forEach(b => b.addEventListener("click", () => { input.value = b.dataset.q; location.hash = "#/search?q=" + encodeURIComponent(b.dataset.q); }));
  if (!q) return;
  try {
    const data = await fetchJson("/api/search?q=" + encodeURIComponent(q)); if (!ctx.alive()) return;
    $("#search-results").innerHTML = `<div class="search-summary">找到 <b>${data.count}</b> 篇相关笔记 <span class="faint">· ${data.ms.toFixed(1)} ms</span>${data.count === 60 ? " · 仅显示前 60 篇" : ""}</div>` + (data.results.length ? data.results.map(r => { const mi = moduleInfo(r.module); return `<a class="result-card" href="${noteHref(r.id)}" style="--mc:${mi.color}"><div class="rc-top"><span class="module-chip"><span class="module-dot" style="--dot:${mi.color};width:5px;height:5px"></span>${esc(mi.name)}</span>${r.tags.slice(0, 4).map(t => `<span class="tag">#${esc(t)}</span>`).join("")}</div><h3>${markText(r.title, q)}</h3><p class="snippet">${markText(r.snippet, q)}</p></a>`; }).join("") : emptyState("没有找到匹配的笔记", "换一个词、减少限定，或者试试它的英文/中文同义表达。"));
  } catch (err) { $("#search-results").innerHTML = emptyState("检索暂时不可用", err.message); }
}

/* ───────────────────────────── Note ───────────────────────────── */
async function showNote(ctx) {
  loading("正在展开笔记…"); await ensureOverview(); if (!ctx.alive()) return;
  const id = ctx.params.get("p") || ""; let doc;
  try { doc = await fetchJson("/api/doc?p=" + encodeURIComponent(id)); } catch (err) { if (!ctx.alive()) return; setView(`<div class="view page-head"><h1>这篇笔记没有找到</h1><p class="desc">它可能不属于公开发布范围，或已经移动。${esc(err.message)}</p><p><a class="btn soft" href="#/">返回星图首页</a></p></div>`); return; }
  if (!ctx.alive()) return; const mi = moduleInfo(doc.module); document.title = `${stripMd(doc.title)} · 航海学知识星图`;
  const m = state.ov.modules.find(x => x.id === doc.module); const siblings = m?.docs || []; const idx = siblings.findIndex(x => x.id === doc.id);
  const prev = idx > 0 ? siblings[idx - 1] : null, next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
  const fmRows = Object.entries(doc.fm || {}).filter(([k, v]) => v && !["source_pdf", "status"].includes(k)).slice(0, 7);
  const dateText = doc.updated ? new Date(doc.updated).toLocaleString("zh-CN", { hour12: false }) : "";
  setView(`<div class="view note-shell" style="--mc:${mi.color}">
    <div class="note-main">
      <div class="crumbs"><a href="#/">星图首页</a><span class="breadcrumb-sep">/</span><a href="${moduleHref(mi.id)}">${esc(mi.name)}</a><span class="breadcrumb-sep">/</span><span>${esc(stripMd(doc.title))}</span></div>
      <div class="note-topbar"><span class="badge"><span class="module-dot" style="--dot:${mi.color};width:6px;height:6px"></span>${esc(mi.icon)} ${esc(mi.name)}</span>${doc.status ? `<span class="badge status">${esc(doc.status)}</span>` : ""}${doc.auto_checked ? `<span class="badge status">自动体检已通过 · 非逐字定稿</span>` : ""}<span class="spacer"></span><button class="btn ghost" id="copy-link" style="padding:6px 11px;font-size:11px">↗ 复制本页链接</button></div>
      <article class="article-card"><div class="article" id="article">${doc.html}</div></article>
      <div class="tag-strip">${tagHtml(doc.tags)}</div>
      <div class="doc-footer-nav">${prev ? `<a class="btn ghost" href="${noteHref(prev.id)}" title="${esc(stripMd(prev.title))}">← ${esc(stripMd(prev.title).slice(0, 20))}${stripMd(prev.title).length > 20 ? "…" : ""}</a>` : "<span></span>"}${next ? `<a class="btn ghost" href="${noteHref(next.id)}" title="${esc(stripMd(next.title))}">${esc(stripMd(next.title).slice(0, 20))}${stripMd(next.title).length > 20 ? "…" : ""} →</a>` : ""}</div>
      <footer class="footnote"><span>原文：${esc(doc.id)}</span><span>索引刷新于 ${esc(dateText)}</span></footer>
    </div>
    <aside class="note-aside">
      <div class="aside-box" id="toc-box"><h4>本文目录</h4><div id="toc"></div></div>
      <div class="aside-box"><h4>反向链接 · ${doc.backlinks.length}</h4>${doc.backlinks.length ? doc.backlinks.slice(0, 14).map(b => `<a class="backlink" href="${noteHref(b.id)}">↩ ${esc(stripMd(b.title))}</a>`).join("") : `<div class="faint" style="font-size:11.5px">暂无公开笔记引用本文。</div>`}${doc.backlinks.length > 14 ? `<div class="aside-more">另外 ${doc.backlinks.length - 14} 篇…</div>` : ""}</div>
      ${doc.links.length ? `<div class="aside-box"><h4>继续航行 · ${doc.links.length}</h4>${doc.links.slice(0, 10).map(l => `<a class="backlink" href="${noteHref(l.id)}">→ ${esc(stripMd(l.title))}</a>`).join("")}${doc.links.length > 10 ? `<div class="aside-more">另外 ${doc.links.length - 10} 条链接…</div>` : ""}</div>` : ""}
      <div class="aside-box meta-box"><h4>笔记信息</h4><dl>${doc.created ? `<dt>创建</dt><dd>${esc(doc.created)}</dd>` : ""}${doc.words ? `<dt>字符</dt><dd>${fmt(doc.words)}</dd>` : ""}<dt>文件</dt><dd>${esc(doc.id)}</dd>${fmRows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v.length > 100 ? v.slice(0, 100) + "…" : v)}</dd>`).join("")}</dl></div>
    </aside>
  </div>`);
  const article = $("#article");
  // Exported note HTML contains relative media/… paths so the same snapshot
  // works on any static host. On the public GitHub Pages mirror, resolve those
  // content-addressed images through the faster CDN of the same public repo.
  const cdnBase = publicCdnBase();
  if (cdnBase) $$('img[src^="media/"]', article).forEach(img => { img.src = cdnBase + img.getAttribute("src"); });
  // Wrap wide tables for horizontal scrolling without changing table semantics.
  $$("table", article).forEach(t => { if (t.parentElement.classList.contains("table-wrap")) return; const w = document.createElement("div"); w.className = "table-wrap"; t.parentNode.insertBefore(w, t); w.appendChild(t); });
  $$("img", article).forEach(img => { img.loading = "lazy"; img.tabIndex = 0; img.style.cursor = "zoom-in"; });
  const headings = $$("h2, h3", article); const toc = $("#toc");
  if (headings.length) {
    toc.innerHTML = headings.map(h => `<button type="button" class="toc-btn toc-${h.tagName === "H2" ? "h2" : "h3"}" data-target="${esc(h.id)}">${esc(h.textContent)}</button>`).join("");
    $$("button", toc).forEach(b => b.addEventListener("click", () => { const target = document.getElementById(b.dataset.target); if (target) target.scrollIntoView({ behavior: "smooth", block: "start" }); }));
    const links = $$("button", toc);
    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver(entries => { for (const e of entries) if (e.isIntersecting) { links.forEach(l => l.classList.toggle("active", l.dataset.target === e.target.id)); } }, { rootMargin: "-95px 0px -68% 0px", threshold: 0 });
      headings.forEach(h => obs.observe(h)); ctx.cleanups.push(() => obs.disconnect());
    }
  } else { $("#toc-box").style.display = "none"; }
  article.addEventListener("click", e => { const link = e.target.closest("a[data-doc]"); if (link) return; if (e.target.tagName === "IMG") openLightbox(e.target.src, e.target.alt); });
  article.addEventListener("keydown", e => { if (e.target.tagName === "IMG" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openLightbox(e.target.src, e.target.alt); } });
  $("#copy-link").addEventListener("click", async () => { try { await navigator.clipboard.writeText(location.href); toast("已复制这篇笔记的链接"); } catch (_) { window.prompt("复制此链接", location.href); } });
}
function openLightbox(src, alt = "") { const lb = $("#lightbox"); $("img", lb).src = src; $("img", lb).alt = alt; lb.classList.add("open"); }
function closeLightbox() { $("#lightbox").classList.remove("open"); }

/* ───────────────────────────── Vocabulary ─────────────────────── */
function unpackVocab(data) {
  if (state.vocabData) return state.vocabData;
  const main = [], abbrs = [], units = [];
  for (const t of data.tables) {
    if (t.headers.includes("English")) {
      for (const r of t.rows) main.push({ type: "main", group: t.subsection.replace(/^[一二三四五六七八九十]+、/, ""), en: r[0], zh: r[1], src: r[2] || "" });
    } else if (t.headers[0].includes("缩写")) {
      for (const r of t.rows) abbrs.push({ type: "abbr", group: "缩写、代号与船型简称", en: r[0], full: r[1], zh: r[2], src: r[3] || "" });
    } else if (t.headers[0].includes("单位")) {
      for (const r of t.rows) units.push({ type: "unit", group: "计量单位与符号", en: r[0], zh: r[1], src: r[2] || "" });
    }
  }
  state.vocabData = { main, abbrs, units, all: [...main, ...abbrs, ...units] };
  return state.vocabData;
}
function vocabDeck(data, q) {
  const un = unpackVocab(data); const query = q.trim().toLowerCase();
  return query ? un.main.filter(x => [x.en, x.zh, x.src, x.group].join(" ").toLowerCase().includes(query)) : un.main;
}
function renderVocabBody(data) {
  const ui = state.vocabUi, body = $("#vocab-body"); if (!body) return; const query = ui.q.trim().toLowerCase();
  if (ui.mode === "cards") {
    const deck = vocabDeck(data, ui.q); if (ui.index >= deck.length) ui.index = 0;
    $("#study-count").textContent = `${deck.length} 张可翻词卡`;
    if (!deck.length) { body.innerHTML = emptyState("没有匹配的词卡", "换一个关键词，或切到列表查看缩写和单位。"); return; }
    const item = deck[ui.index]; const pct = ((ui.index + 1) / deck.length) * 100;
    body.innerHTML = `<div class="flash-stage">
      <div class="flashcard">
        <div class="flash-index">WORD · ${String(ui.index + 1).padStart(3, "0")} / ${deck.length}</div><div class="flash-tag">${esc(item.group)}</div>
        <div class="flash-word">${esc(item.en)}</div><div class="flash-type">English term</div>
        <div class="flash-answer${ui.revealed ? "" : " hidden"}"><div class="flash-divider"></div><div class="flash-meaning">${esc(item.zh)}</div><div class="flash-source">教材出处：${esc(item.src)}</div></div>
        ${ui.revealed ? "" : '<div class="flash-hint">先在心里说出中文与教材语境，再揭晓答案。</div>'}
      </div>
      <div class="flash-actions"><button class="flash-btn" data-flash="prev">← 上一个</button><button class="flash-btn reveal" data-flash="reveal">${ui.revealed ? "遮住释义" : "显示释义"}</button><button class="flash-btn" data-flash="random">随机一张</button><button class="flash-btn" data-flash="next">下一个 →</button></div>
      <div class="flash-progress"><span>${ui.index + 1}</span><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><span>${deck.length}</span></div>
      <div class="faint" style="font-size:11px;margin-top:14px">按 ← / → 翻词卡，按空格 / Enter 显示或遮住释义</div>
    </div>`; return;
  }
  const un = unpackVocab(data); const filter = x => !query || [x.en, x.zh, x.full, x.src, x.group].join(" ").toLowerCase().includes(query);
  const main = un.main.filter(filter), abbrs = un.abbrs.filter(filter), units = un.units.filter(filter), total = main.length + abbrs.length + units.length;
  $("#study-count").textContent = `${total} 个词项`;
  if (!total) { body.innerHTML = emptyState("没有匹配的词项", "试试更短的英文或中文关键词。"); return; }
  let idx = 0;
  const mainItems = main.map(x => `<div class="vocab-item"><div><div class="en">${esc(x.en)}</div><span class="src">${esc(x.src)}</span></div><div class="zh">${esc(x.zh)}</div></div>`).join("");
  const grouped = []; for (const x of main) { let g = grouped.find(v => v.name === x.group); if (!g) grouped.push(g = { name: x.group, items: [] }); g.items.push(x); }
  body.innerHTML = (main.length ? `<div class="vocab-section"><h2 class="vocab-section-title">英文词项主表 <span class="cnt">${main.length}</span></h2>${grouped.map(g => `<div style="margin-bottom:18px"><h3 class="vocab-section-title" style="font-size:16px;margin-bottom:9px;color:var(--muted)">${esc(g.name)} <span class="cnt">${g.items.length}</span></h3><div class="vocab-grid">${g.items.map(x => `<div class="vocab-item"><div><div class="en">${esc(x.en)}</div><span class="src">${esc(x.src)}</span></div><div class="zh">${esc(x.zh)}</div></div>`).join("")}</div></div>`).join("")}</div>` : "") +
    (abbrs.length ? `<div class="vocab-section"><h2 class="vocab-section-title">缩写、代号与船型简称 <span class="cnt">${abbrs.length}</span></h2><div class="vocab-grid">${abbrs.map(x => `<div class="vocab-item abbr"><div><div class="en">${esc(x.en)}</div><span class="src">${esc(x.src)}</span></div><div class="mean">${esc(x.full)}<small>${esc(x.zh)}</small></div></div>`).join("")}</div></div>` : "") +
    (units.length ? `<div class="vocab-section"><h2 class="vocab-section-title">计量单位与符号 <span class="cnt">${units.length}</span></h2><div class="vocab-grid">${units.map(x => `<div class="vocab-item abbr"><div><div class="en">${esc(x.en)}</div><span class="src">${esc(x.src)}</span></div><div class="mean">${esc(x.zh)}</div></div>`).join("")}</div></div>` : "");
}
async function showVocab(ctx) {
  loading("正在整理英语词卡…"); await ensureOverview(); let data; try { data = await fetchJson("/api/vocab"); } catch (err) { setView(emptyState("词卡数据暂时不可用", err.message)); return; } if (!ctx.alive()) return; state.vocab = data; document.title = "英语词卡 · 航海学知识星图";
  const un = unpackVocab(data);
  setView(`<div class="view">
    <section class="study-hero"><div><div class="kicker">MARITIME ENGLISH · VOCABULARY DECK</div><h1>航海英语 · 词汇甲板</h1><p>来自《船舶结构与货运》第一、二章教材分课的英语词项：${un.main.length} 个主表词条，另附 ${un.abbrs.length} 个缩写代号与 ${un.units.length} 个计量单位。先见英文想中文，再翻到出处回原书。</p></div><div class="hero-glyph">Aa</div></section>
    <div class="study-toolbar"><label class="study-search"><span class="ico">⌕</span><input id="vocab-search" type="search" placeholder="查单词、缩写或中文释义…" value="${esc(state.vocabUi.q)}" aria-label="筛选词汇"></label><div style="display:flex;align-items:center;gap:10px"><span class="study-count" id="study-count"></span><div class="view-switch" role="tablist"><button data-mode="cards" role="tab" aria-selected="${state.vocabUi.mode === "cards"}">词卡模式</button><button data-mode="list" role="tab" aria-selected="${state.vocabUi.mode === "list"}">列表速查</button></div></div></div>
    <div id="vocab-body"></div>
    <div class="study-note">来源：<a href="${noteHref(data.source)}">${esc(data.title)}</a>。${esc(data.status || "")}。词项对应教材语境，不是海事通用词典；缩写全称有争议之处以原分课“待核”标注为准。</div>
  </div>`);
  $("#vocab-search").addEventListener("input", e => { state.vocabUi.q = e.target.value; state.vocabUi.index = 0; state.vocabUi.revealed = false; renderVocabBody(data); });
  $$("[data-mode]").forEach(b => b.addEventListener("click", () => { state.vocabUi.mode = b.dataset.mode; state.vocabUi.revealed = false; $$("[data-mode]").forEach(x => x.setAttribute("aria-selected", x.dataset.mode === b.dataset.mode ? "true" : "false")); renderVocabBody(data); }));
  const onKey = e => { if (state.vocabUi.mode !== "cards" || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return; const deck = vocabDeck(data, state.vocabUi.q); if (!deck.length) return; if (e.key === "ArrowRight") { state.vocabUi.index = (state.vocabUi.index + 1) % deck.length; state.vocabUi.revealed = false; renderVocabBody(data); e.preventDefault(); } else if (e.key === "ArrowLeft") { state.vocabUi.index = (state.vocabUi.index - 1 + deck.length) % deck.length; state.vocabUi.revealed = false; renderVocabBody(data); e.preventDefault(); } else if (e.key === " " || e.key === "Enter") { if (e.target.closest("button")) return; state.vocabUi.revealed = !state.vocabUi.revealed; renderVocabBody(data); e.preventDefault(); } };
  document.addEventListener("keydown", onKey); ctx.cleanups.push(() => document.removeEventListener("keydown", onKey));
  $("#vocab-body").addEventListener("click", e => { const btn = e.target.closest("[data-flash]"); if (!btn) return; const deck = vocabDeck(data, state.vocabUi.q), a = btn.dataset.flash; if (!deck.length) return; if (a === "reveal") state.vocabUi.revealed = !state.vocabUi.revealed; else { if (a === "next") state.vocabUi.index = (state.vocabUi.index + 1) % deck.length; if (a === "prev") state.vocabUi.index = (state.vocabUi.index - 1 + deck.length) % deck.length; if (a === "random") state.vocabUi.index = Math.floor(Math.random() * deck.length); state.vocabUi.revealed = false; } renderVocabBody(data); });
  renderVocabBody(data);
}

/* ───────────────────────────── Terminology ─────────────────────── */
function renderTermsBody(data) {
  const box = $("#terms-body"); if (!box) return; const q = state.termsQ.trim().toLowerCase();
  let count = 0;
  const termTables = data.tables.filter(t => t.headers[0] === "中文术语"); const pairTables = data.tables.filter(t => t.headers[0] === "A vs B");
  const htmlTerm = termTables.map(t => { const rows = t.rows.filter(r => !q || [r[0], r[1], r[2], r[3]].join(" ").toLowerCase().includes(q)); count += rows.length; if (!rows.length) return ""; return `<section class="term-section"><div class="term-section-head"><h2>${esc(t.section)}</h2><span class="line"></span><span class="cnt">${rows.length} 条</span></div><div class="term-grid">${rows.map(r => `<article class="term-card"><div class="term-top"><div class="term-cn">${esc(r[0])}</div><span class="term-src">${esc(r[3] || "")}</span></div><div class="term-en">${esc(r[1] || "—")}</div><p class="term-def">${esc(r[2] || "")}</p></article>`).join("")}</div></section>`; }).join("");
  const htmlPair = pairTables.map(t => { const rows = t.rows.filter(r => !q || [r[0], r[1], r[2]].join(" ").toLowerCase().includes(q)); count += rows.length; if (!rows.length) return ""; return `<section class="term-section"><div class="term-section-head"><h2>${esc(t.section)}</h2><span class="line"></span><span class="cnt">${rows.length} 组</span></div><div class="term-grid">${rows.map(r => `<article class="term-card pair-card"><div class="term-top"><div class="term-cn">${esc(r[0])}</div><span class="term-src">${esc(r[2] || "")}</span></div><p class="term-def">${esc(r[1] || "")}</p></article>`).join("")}</div></section>`; }).join("");
  $("#terms-count").textContent = `${count} 条内容`; box.innerHTML = count ? htmlTerm + htmlPair : emptyState("没有找到匹配的术语", "试试“甲板”“double skin”“舵”或“舱壁”。");
}
async function showTerms(ctx) {
  loading("正在整理专业术语…"); await ensureOverview(); let data; try { data = await fetchJson("/api/terms"); } catch (err) { setView(emptyState("术语数据暂时不可用", err.message)); return; } if (!ctx.alive()) return; state.terms = data; document.title = "专业术语 · 航海学知识星图";
  setView(`<div class="view">
    <section class="study-hero terms-hero"><div><div class="kicker">PROFESSIONAL TERMS · DOMAIN LESSONS</div><h1>专业术语 · 学科课堂</h1><p>和航海英语的“记单词”分开：这里把每个概念的中文术语、教材英文对应、工程定义和出处放在一起。按船体组成 → 船型 → 骨架 → 舷侧甲板舱壁的教材顺序学习。</p></div><div class="hero-glyph">§</div></section>
    <div class="study-toolbar"><label class="study-search"><span class="ico">⌕</span><input id="terms-search" type="search" placeholder="筛选中文术语、English term 或定义…" value="${esc(state.termsQ)}" aria-label="筛选术语"></label><span class="study-count" id="terms-count"></span></div>
    <div id="terms-body"></div>
    <div class="study-note">来源：<a href="${noteHref(data.source)}">${esc(data.title)}</a>。${esc(data.status || "")}。这 ${data.count} 条是教材原文的 OCR 教材口径整理；定义用于帮助理解和回忆，不等同于 SOLAS/LSA 等法规的法定定义。</div>
  </div>`);
  const input = $("#terms-search"); input.addEventListener("input", () => { state.termsQ = input.value; renderTermsBody(data); }); renderTermsBody(data);
}

/* ───────────────────────────── Knowledge graph ────────────────── */
async function showGraph(ctx) {
  loading("正在点亮知识星辰…"); await ensureOverview(); let data; try { data = await fetchJson("/api/graph"); } catch (err) { setView(emptyState("知识图谱暂时不可用", err.message)); return; } if (!ctx.alive()) return; state.graph = data; document.title = "知识图谱 · 航海学知识星图";
  const presentModules = data.modules.filter(m => data.nodes.some(n => n.module === m.id)).sort((a, b) => b.count - a.count);
  setView(`<div class="view graph-page">
    <div class="graph-head"><div><div class="eyebrow" style="margin-bottom:7px">KNOWLEDGE CONSTELLATION</div><h1>星图 · <span style="color:var(--cyan)">${data.nodes.length}</span> 颗知识星辰</h1><p>每一颗星是一篇公开笔记，亮度/大小与连接数相关，金色连线是笔记间的双向引用。拖拽节点、滚轮缩放、悬停查看详情。</p></div><div class="graph-tools"><div class="graph-search"><span class="faint">⌕</span><input id="graph-q" type="search" placeholder="定位星点：舭龙骨 / 主船体…" aria-label="搜索图谱节点"><button id="graph-go" type="button">定位</button></div><button class="icon-btn" id="graph-reset" title="回到全图视角" aria-label="重置图谱视角">⟲</button></div></div>
    <div class="graph-layout">
      <div class="graph-panel" id="graph-panel"><svg id="graph-svg" role="img" aria-label="航海学知识图谱：节点为笔记，连线为引用关系"></svg><div class="graph-legend">${presentModules.slice(0, 8).map(m => `<span class="lg-chip"><span class="lg-dot" style="--dc:${moduleInfo(m.id).color}"></span>${esc(moduleInfo(m.id).name)} ${m.count}</span>`).join("")}${presentModules.length > 8 ? `<span class="lg-chip">＋${presentModules.length - 8} 个领域</span>` : ""}</div><div class="graph-tooltip" id="graph-tip"></div><div class="graph-hint">拖拽 · 滚轮缩放 · 悬停查看 · 双击打开笔记</div></div>
      <aside class="graph-side"><div class="node-card" id="node-card"><div class="node-empty"><div class="big">✺</div><div>把指针移到任意一颗星上<br>查看它的标题、领域与摘录。</div></div></div><div class="graph-list"><h4>核心节点 · 连接数排行</h4><div class="gl-items" id="gl-items"></div></div><div class="graph-help">颜色代表所属知识领域；同域的笔记会在相近区域成团，跨域引用会把不同星团连起来。</div></aside>
    </div>
  </div>`);
  if (!window.d3) { setView(emptyState("图谱引擎未加载", "请刷新页面重试。")); return; }
  const d3 = window.d3; const panel = $("#graph-panel"), svgEl = $("#graph-svg");
  const width = Math.max(500, panel.clientWidth), height = Math.max(430, panel.clientHeight);
  const svg = d3.select(svgEl); svg.selectAll("*").remove(); svg.attr("viewBox", `0 0 ${width} ${height}`).attr("preserveAspectRatio", "xMidYMid meet");
  const defs = svg.append("defs");
  const glow = defs.append("filter").attr("id", "glow").attr("x", "-80%").attr("y", "-80%").attr("width", "260%").attr("height", "260%"); glow.append("feGaussianBlur").attr("stdDeviation", "2.6").attr("result", "col"); const merge = glow.append("feMerge"); merge.append("feMergeNode").attr("in", "col"); merge.append("feMergeNode").attr("in", "SourceGraphic");
  const nodes = data.nodes.map(n => ({ ...n })), links = data.links.map(l => ({ source: l.source, target: l.target, weight: l.weight || 1 }));
  const byId = new Map(nodes.map(n => [n.id, n])); const linked = new Map(nodes.map(n => [n.id, new Set()]));
  for (const l of links) { linked.get(l.source)?.add(l.target); linked.get(l.target)?.add(l.source); }
  const active = [...new Set(nodes.map(n => n.module))].filter(id => id !== "00-首页");
  const anchors = new Map(); const cols = Math.ceil(Math.sqrt(active.length)), rows = Math.ceil(active.length / cols);
  active.forEach((id, i) => { const angle = (i / active.length) * Math.PI * 2 - Math.PI / 2; const rx = width * .365, ry = height * .37; anchors.set(id, { x: width / 2 + Math.cos(angle) * rx, y: height / 2 + Math.sin(angle) * ry }); });
  for (const n of nodes) { const a = anchors.get(n.module) || { x: width / 2, y: height / 2 }; n.ax = a.x; n.ay = a.y; }
  const rOf = n => 4 + Math.min(13, Math.sqrt(n.degree) * 1.9);
  const shape = n => n.module === "00-首页" ? "✦" : n.id.endsWith("00-总览.md") || n.id.includes("知识地图") ? "★" : n.id.includes("词课") || n.id.includes("术语课") ? "◆" : null;
  // At the overview zoom only the most connected stars carry a name label;
  // zoom in to reveal the rest instead of turning the chart into text soup.
  // Progressive disclosure: a handful of landmark names at overview, more
  // when zooming in, and all names once the stars are far enough apart.
  const byDegree = [...nodes].sort((a, b) => b.degree - a.degree || b.words - a.words);
  const narrow = width < 600;
  const primaryLabels = new Set(byDegree.slice(0, narrow ? 6 : 14));
  const midLabels = new Set(byDegree.slice(0, narrow ? 28 : 58));
  const showsLabel = d => primaryLabels.has(d);
  let currentK = 1, pinned = null, hoverFocus = null;
  function updateLabels() {
    const active = hoverFocus || pinned;
    let named = null;
    if (active) {
      // Keep the focused star and its strongest neighbours named; the rest
      // stay highlighted as dots so a hub like 首页 does not flood the view.
      const nearIds = [...(linked.get(active.id) || [])].map(id => byId.get(id)).filter(Boolean).sort((a, b) => b.degree - a.degree || b.words - a.words);
      named = new Set([active.id, ...nearIds.slice(0, narrow ? 11 : 15).map(n => n.id)]);
    }
    node.selectAll(".gnode-label").style("opacity", d => active ? (named.has(d.id) ? 1 : 0) : (currentK >= 1.95 || (currentK >= 1.28 && midLabels.has(d)) || showsLabel(d)) ? 1 : 0);
  }
  const zoom = d3.zoom().scaleExtent([.35, 4.5]).on("zoom", event => { root.attr("transform", event.transform); currentK = event.transform.k; updateLabels(); });
  const root = svg.append("g");
  svg.call(zoom).on("dblclick.zoom", null);
  const link = root.append("g").attr("class", "graph-links").selectAll("line").data(links).join("line").attr("class", "glink").attr("stroke", "#79aeca").attr("stroke-opacity", l => .13 + Math.min(.17, l.weight * .035)).attr("stroke-width", l => .55 + Math.sqrt(l.weight || 1) * .35);
  const simulation = d3.forceSimulation(nodes).force("link", d3.forceLink(links).id(d => d.id).distance(l => 27 + Math.min(42, (byId.get(l.target.id || l.target)?.degree || 0) * 1.4)).strength(.085)).force("charge", d3.forceManyBody().strength(d => -44 - d.degree * 4.5).distanceMax(330)).force("collide", d3.forceCollide().radius(d => rOf(d) + 3.6)).force("x", d3.forceX(d => d.ax).strength(d => d.degree >= 20 ? .055 : .20)).force("y", d3.forceY(d => d.ay).strength(d => d.degree >= 20 ? .06 : .22)).alphaDecay(.03).velocityDecay(.4);
  const node = root.append("g").attr("class", "graph-nodes").selectAll("g").data(nodes).join("g").attr("class", "gnode").style("opacity", 0).attr("tabindex", 0).attr("role", "link").attr("aria-label", d => `${d.title}（${d.degree} 条连线）`);
  node.append("circle").attr("r", d => rOf(d) + (["00-首页"].includes(d.module) ? 3 : 0)).attr("fill", d => moduleInfo(d.module).color).attr("stroke", "rgba(237,249,252,.58)").attr("stroke-width", .75).attr("filter", d => d.degree >= 4 ? "url(#glow)" : null);
  node.filter(d => shape(d)).append("text").attr("text-anchor", "middle").attr("dy", "0.36em").attr("font-size", d => d.module === "00-首页" ? "9" : "8").attr("fill", "#062030").style("font-weight", "800").style("pointer-events", "none").text(d => shape(d));
  node.append("text").attr("class", "gnode-label").attr("x", d => rOf(d) + 4).attr("y", 3.5).text(d => { const t = d.title.length > 15 ? d.title.slice(0, 14) + "…" : d.title; return t.replace(/课件|校阅稿/g, m => m).slice(0, 26); }).style("fill", "#cde3ec").style("font-size", "10px").style("font-weight", "500").style("paint-order", "stroke").style("stroke", "#071522").style("stroke-width", "3px").style("stroke-linejoin", "round").style("opacity", d => showsLabel(d) ? 1 : 0).style("pointer-events", "none");
  node.append("title").text(d => `${d.title} · ${d.degree} 条连线`);
  const tip = $("#graph-tip"), card = $("#node-card");
  function cardHtml(d) { const mi = moduleInfo(d.module); return `<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap"><span class="badge" style="display:inline-flex;align-items:center;gap:6px;font-size:10.5px;color:${mi.color}"><span class="module-dot" style="--dot:${mi.color};width:6px;height:6px"></span>${esc(mi.icon)} ${esc(mi.name)}</span><span class="tag">${esc(d.module.split("-")[0])} · 领域</span></div><h3>${esc(stripMd(d.title))}</h3><p class="excerpt">${esc(d.excerpt || "")}${d.excerpt?.length >= 69 ? "…" : ""}</p><div class="statline"><span><b>${d.degree}</b> 条连线</span><span><b>${fmt(d.words)}</b> 字符</span></div><div class="mini-tags" style="margin:-4px 0 13px">${tagHtml(d.tags, 4)}</div><a class="btn soft" href="${noteHref(d.id)}">打开笔记 →</a>`; }
  function preview(d) { card.innerHTML = cardHtml(d); }
  function applyFocus(d) {
    hoverFocus = d && d !== pinned ? d : null;
    const f = d || pinned;
    if (!f) {
      node.style("opacity", 1);
      link.attr("stroke-opacity", l => .13 + Math.min(.17, l.weight * .035)).attr("stroke", "#79aeca");
      updateLabels();
      return;
    }
    const near = new Set([f.id, ...(linked.get(f.id) || [])]);
    node.style("opacity", n => near.has(n.id) ? 1 : .13);
    link.attr("stroke", l => { const s = l.source.id || l.source, t = l.target.id || l.target; return s === f.id || t === f.id ? "#ffd36d" : "#79aeca"; }).attr("stroke-opacity", l => { const s = l.source.id || l.source, t = l.target.id || l.target; return s === f.id || t === f.id ? .7 : .035; });
    updateLabels();
  }
  function showTip(event, d) { tip.innerHTML = `<b style="color:${moduleInfo(d.module).color}">${esc(stripMd(d.title))}</b><br><span style="color:#91b2c3">${d.degree} 条连线 · 双击打开</span>`; tip.classList.add("show"); const rect = panel.getBoundingClientRect(); let x = event.clientX - rect.left + 14, y = event.clientY - rect.top + 14; x = Math.min(x, rect.width - 225); y = Math.min(y, rect.height - 66); tip.style.left = Math.max(7, x) + "px"; tip.style.top = Math.max(7, y) + "px"; }
  node.on("mouseenter", (event, d) => { applyFocus(d); preview(d); showTip(event, d); }).on("mousemove", (event, d) => showTip(event, d)).on("mouseleave", () => { tip.classList.remove("show"); applyFocus(null); resetCard(); }).on("dblclick", (event, d) => { event.stopPropagation(); location.hash = noteHref(d.id); }).on("keydown", (event, d) => { if (event.key === "Enter") location.hash = noteHref(d.id); });
  function resetCard() { if (pinned) preview(pinned); else if (!card.dataset.keep) card.innerHTML = `<div class="node-empty"><div class="big">✺</div><div>把指针移到任意一颗星上<br>查看它的标题、领域与摘录。</div></div>`; }
  node.call(d3.drag().on("start", (event, d) => { if (!event.active) simulation.alphaTarget(.22).restart(); d.fx = d.x; d.fy = d.y; }).on("drag", (event, d) => { d.fx = event.x; d.fy = event.y; }).on("end", (event, d) => { if (!event.active) simulation.alphaTarget(0); d.fx = null; d.fy = null; }));
  simulation.on("tick", () => { link.attr("x1", d => d.source.x).attr("y1", d => d.source.y).attr("x2", d => d.target.x).attr("y2", d => d.target.y); node.attr("transform", d => `translate(${d.x},${d.y})`); }).on("end", () => node.transition().duration(450).style("opacity", 1));
  // Make nodes visible quickly while still allowing simulation to settle.
  setTimeout(() => node.style("opacity", 1), 1100);
  function focusNode(d) { if (!d) return; pinned = d; card.dataset.keep = "1"; preview(d); applyFocus(d); svg.transition().duration(650).call(zoom.transform, d3.zoomIdentity.translate(width / 2, height / 2).scale(1.7).translate(-d.x, -d.y)); }
  $("#graph-go").addEventListener("click", () => { const q = $("#graph-q").value.trim().toLowerCase(); if (!q) return; const d = nodes.find(n => n.title.toLowerCase() === q) || nodes.find(n => n.title.toLowerCase().includes(q)) || nodes.find(n => n.id.toLowerCase().includes(q)); if (!d) { toast(`星图上没有找到「${q}」`, true); return; } focusNode(d); });
  $("#graph-q").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("#graph-go").click(); } });
  $("#graph-reset").addEventListener("click", () => { pinned = null; hoverFocus = null; card.dataset.keep = ""; svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity); applyFocus(null); resetCard(); });
  const cores = [...nodes].sort((a, b) => b.degree - a.degree || b.words - a.words).slice(0, 12);
  $("#gl-items").innerHTML = cores.map(n => { const mi = moduleInfo(n.module); return `<div class="gl-item" data-id="${esc(n.id)}" role="button" tabindex="0" title="${esc(n.title)}"><span class="gl-dot" style="--gc:${mi.color}"></span><span class="gl-title">${esc(stripMd(n.title))}</span><span class="gl-deg">${n.degree}</span></div>`; }).join("");
  $$("#gl-items .gl-item").forEach(el => { const run = () => focusNode(byId.get(el.dataset.id)); el.addEventListener("click", run); el.addEventListener("keydown", e => { if (e.key === "Enter") run(); }); });
  ctx.cleanups.push(() => { simulation.stop(); svg.on(".zoom", null); });
}

/* ───────────────────────────── SSE / routing ──────────────────── */
function setLive(online) { const pill = $("#live-pill"); pill.classList.toggle("reconnecting", !online); $("#live-text").textContent = online ? "实时同步" : "重新连接…"; }
function connectEvents() {
  if (STATIC_MODE) {
    setLive(true);
    const pill = $("#live-pill"); $("#live-text").textContent = "云端静态版";
    pill.title = "这是已发布到云端的只读快照；本地 Obsidian 更新后需重新发布。";
    const foot = $(".side-foot b");
    if (foot) foot.innerHTML = '<span style="color:var(--mint)">●</span> 只读镜像 · 云端静态版';
    return;
  }
  const es = new EventSource("/api/events");
  es.onopen = () => setLive(true);
  es.onerror = () => setLive(false);
  es.addEventListener("ready", e => { setLive(true); try { const d = JSON.parse(e.data); if (state.rev !== null && d.revision !== state.rev) backgroundRefresh(d); } catch (_) {} });
  es.addEventListener("update", e => { try { const d = JSON.parse(e.data); if (state.rev !== null && d.revision !== state.rev) backgroundRefresh(d); } catch (_) {} });
  es.addEventListener("build-error", e => { try { const d = JSON.parse(e.data); toast(d.message || "知识库重建失败，保留上一版本。", true); } catch (_) {} });
}
let refreshTimer = null;
function backgroundRefresh(data) {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    try {
      const old = state.ov; state.ov = await fetchJson("/api/overview"); state.rev = state.ov.revision; state.vocabData = null;
      const side = $("#module-nav"); if (side) side.innerHTML = state.ov.modules.map(m => { const info = moduleInfo(m.id); return `<a class="module-link" href="${moduleHref(m.id)}" data-module="${esc(m.id)}"><span class="module-dot" style="--dot:${info.color}"></span>${esc(m.name)}<span class="count">${m.count}</span></a>`; }).join("");
      const y = window.scrollY; await route(true); requestAnimationFrame(() => window.scrollTo(0, y));
      toast("知识库已更新，当前页面已同步最新内容。");
    } catch (err) { setLive(false); toast("检测到更新，但暂时无法读取最新版本。", true); }
  }, 240);
}
async function route(silent = false) {
  state.token++; const token = state.token; for (const fn of state.cleanup) { try { fn(); } catch (_) {} } state.cleanup = [];
  document.body.classList.remove("drawer-open"); closeLightbox();
  const raw = location.hash.replace(/^#/, "") || "/"; const [pathPart, queryPart = ""] = raw.split("?"); const path = pathPart.startsWith("/") ? pathPart : "/" + pathPart;
  const params = new URLSearchParams(queryPart);
  setActiveNav(path); $$("#sidebar [data-module]").forEach(a => a.classList.toggle("active", path === "/module" && a.dataset.module === params.get("m")));
  const ctx = { params, alive: () => token === state.token, cleanups: state.cleanup };
  if (!silent) window.scrollTo({ top: 0, behavior: "instant" });
  try {
    if (path === "/") await showHome(ctx);
    else if (path === "/module") await showModule(ctx);
    else if (path === "/note") await showNote(ctx);
    else if (path === "/search") await showSearch(ctx);
    else if (path === "/graph") await showGraph(ctx);
    else if (path === "/vocab") await showVocab(ctx);
    else if (path === "/terms") await showTerms(ctx);
    else { document.title = "404 · 航海学知识星图"; setView(`<div class="view page-head"><div class="eyebrow">OFF THE CHART</div><h1>404 · 这条航线尚未绘入海图</h1><p class="desc">页面不存在，但知识库还有 ${state.ov?.stats.notes || "很多"} 篇笔记等你探索。</p><p><a class="btn soft" href="#/">返回星图首页</a></p></div>`); }
  } catch (err) { if (ctx.alive()) { console.error(err); setView(`<div class="view page-head"><h1>暂时无法读取这份内容</h1><p class="desc">${esc(err.message || "请稍后刷新重试。")}</p><p><a class="btn soft" href="#/">返回星图首页</a></p></div>`); } }
}

function initShell() {
  const saved = (() => { try { return localStorage.getItem("haixue-theme"); } catch (_) { return null; } })();
  if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
  const syncThemeButton = () => { $("#theme-btn").textContent = document.documentElement.dataset.theme === "light" ? "☾" : "☼"; };
  syncThemeButton();
  $("#theme-btn").addEventListener("click", () => { const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = next; try { localStorage.setItem("haixue-theme", next); } catch (_) {} syncThemeButton(); });
  $("#menu-btn").addEventListener("click", () => document.body.classList.toggle("drawer-open")); $("#sidebar-scrim").addEventListener("click", () => document.body.classList.remove("drawer-open"));
  $("#sidebar").addEventListener("click", e => { if (e.target.closest("a")) document.body.classList.remove("drawer-open"); });
  $("#lightbox").addEventListener("click", closeLightbox);
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeLightbox(); document.body.classList.remove("drawer-open"); } });
  window.addEventListener("hashchange", () => route(false));
  connectEvents();
  route(false);
}
window.addEventListener("DOMContentLoaded", initShell);
