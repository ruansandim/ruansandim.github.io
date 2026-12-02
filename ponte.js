/* Ruan Edutools mudou de endereço: ruansandim.github.io/Edutools -> ruanedutools.pages.dev
   Cada link antigo leva para a mesma página no endereço novo e, na primeira vez em cada
   aparelho, leva junto o que ele guardou aqui (lousas, listas, favoritos, configurações).
   Nada sai do aparelho: os dados vão no # do link (que não é enviado a servidor nenhum)
   ou, se forem grandes, de uma janela para a outra. Created by Ruan Sandim */
(function () {
  "use strict";
  var NOVO = "https://ruanedutools.pages.dev", ENVIADO = "edutools.migr.enviado", LIMITE = 1200000;
  /* endereços para onde a ponte pode devolver quem veio buscar os dados (#volta=) */
  var DESTINOS = [NOVO, "https://edutools.net.br", "https://www.edutools.net.br"];
  var PRIORIDADE = ["edutools-whiteboard", "student-art-museum", "edutools-whiteboard-rec", "md-enem-2024", "md-enem-2023"];

  /* ---------- para onde vai ---------- */
  var caminho = location.pathname, hm = location.hash.match(/^#volta=(.+)$/), destino;
  if (hm) {
    try { destino = decodeURIComponent(hm[1]); } catch (e) { destino = NOVO + "/"; }
    if (!DESTINOS.some(function (o) { return destino.indexOf(o + "/") === 0; })) destino = NOVO + "/";
  } else {
    var m = caminho.match(/^\/edutools(\/.*)?$/i);
    if (m) destino = NOVO + (m[1] || "/") + location.search + location.hash;
    else if (caminho === "/" || /^\/(index|ponte)\.html$/.test(caminho)) destino = NOVO + "/";
    else { naoAchou(); return; }
  }
  var url = new URL(destino), hashOrig = url.hash.slice(1), ORIGEM = url.origin;
  url.hash = "";
  var ir = function (marca) {
    location.replace(url.href + "#edutools-migr=" + marca + (hashOrig ? "~" + encodeURIComponent(hashOrig) : ""));
  };

  var ls;
  try { ls = window.localStorage; ls.getItem(ENVIADO); } catch (e) { location.replace(destino); return; }
  if (ls.getItem(ENVIADO) && !hm) { location.replace(destino); return; }

  mostrar("Moving to the new address…", "");
  var guarda = setTimeout(function () { ir("0"); }, 20000);

  coletar().then(function (pac) {
    if (!Object.keys(pac.ls).length && !pac.idb.length) { clearTimeout(guarda); marcar(); ir("0"); return; }
    /* o maior pedaço que cabe no link, na ordem de importância; as gravações da lousa e os PDFs
       das provas podem ficar de fora (dá para exportar as gravações e recarregar o PDF) */
    var melhor = null, n = 0;
    var passo = function (i) {
      if (i > pac.idb.length) return Promise.resolve();
      return empacotar({ ls: pac.ls, idb: pac.idb.slice(0, i) }).then(function (txt) {
        if (txt.length > LIMITE) return;
        melhor = txt; n = i;
        return passo(i + 1);
      });
    };
    return passo(0).then(function () {
      clearTimeout(guarda);
      var faltam = pac.idb.slice(n).some(function (d) { return d.nome === "edutools-whiteboard" || d.nome === "student-art-museum"; });
      if (melhor && !faltam) { marcar(); ir(melhor); return; }
      pelaJanela(pac);
    });
  }).catch(function () { clearTimeout(guarda); ir("0"); });

  function marcar() { try { ls.setItem(ENVIADO, String(Date.now())); } catch (e) {} }

  /* ---------- coleta ---------- */
  function coletar() {
    var pac = { ls: {}, idb: [] };
    for (var i = 0; i < ls.length; i++) {
      var k = ls.key(i);
      if (k && k !== ENVIADO) pac.ls[k] = ls.getItem(k);
    }
    var lista = (indexedDB.databases ? indexedDB.databases().then(function (l) { return l.map(function (d) { return d.name; }); }, function () { return PRIORIDADE; }) : Promise.resolve(PRIORIDADE));
    return lista.then(function (nomes) {
      nomes = nomes.filter(Boolean).sort(function (a, b) {
        var ia = PRIORIDADE.indexOf(a), ib = PRIORIDADE.indexOf(b);
        return (ia < 0 ? 1 : ia) - (ib < 0 ? 1 : ib);
      });
      return nomes.reduce(function (pr, nome) {
        return pr.then(function () {
          return lerDB(nome).then(function (d) { if (d && d.stores.some(function (s) { return s.linhas.length; })) pac.idb.push(d); }, function () {});
        });
      }, Promise.resolve());
    }).then(function () { return pac; });
  }
  function lerDB(nome) {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(nome);
      r.onupgradeneeded = function () { r.transaction.abort(); };
      r.onerror = function (e) { e.preventDefault(); res(null); };
      r.onsuccess = function () {
        var db = r.result, nomes = Array.prototype.slice.call(db.objectStoreNames);
        if (!nomes.length) { db.close(); res(null); return; }
        var d = { nome: nome, versao: db.version, stores: [] }, tx = db.transaction(nomes, "readonly");
        nomes.forEach(function (sn) {
          var o = tx.objectStore(sn), s = { nome: sn, keyPath: o.keyPath, auto: o.autoIncrement, indices: [], linhas: [] };
          Array.prototype.forEach.call(o.indexNames, function (n) { var ix = o.index(n); s.indices.push({ nome: n, keyPath: ix.keyPath, unico: ix.unique, multi: ix.multiEntry }); });
          d.stores.push(s);
          var c = o.openCursor();
          c.onsuccess = function () { var cur = c.result; if (cur) { s.linhas.push([cur.primaryKey, cur.value]); cur.continue(); } };
        });
        tx.oncomplete = function () { db.close(); res(d); };
        tx.onerror = tx.onabort = function () { db.close(); rej(tx.error); };
      };
    });
  }

  /* ---------- pacote para o link: JSON (com Blob e bytes marcados) -> gzip -> base64url ---------- */
  function b64(u) {
    var s = "", T = 0x8000;
    for (var i = 0; i < u.length; i += T) s += String.fromCharCode.apply(null, u.subarray(i, i + T));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function ser(v) {
    if (v instanceof Blob) return v.arrayBuffer().then(function (b) { return { __edu: "blob", type: v.type, b: b64(new Uint8Array(b)) }; });
    if (v instanceof ArrayBuffer) return Promise.resolve({ __edu: "ab", b: b64(new Uint8Array(v)) });
    if (ArrayBuffer.isView(v)) return Promise.resolve({ __edu: "ta", t: v.constructor.name, b: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) });
    if (v instanceof Date) return Promise.resolve({ __edu: "d", v: v.toISOString() });
    if (v instanceof Map) return ser(Array.from(v.entries())).then(function (a) { return { __edu: "map", v: a }; });
    if (v instanceof Set) return ser(Array.from(v.values())).then(function (a) { return { __edu: "set", v: a }; });
    if (Array.isArray(v)) return Promise.all(v.map(ser));
    if (v && typeof v === "object") {
      var ks = Object.keys(v);
      return Promise.all(ks.map(function (k) { return ser(v[k]); })).then(function (vs) { var o = {}; ks.forEach(function (k, i) { o[k] = vs[i]; }); return o; });
    }
    return Promise.resolve(v);
  }
  function empacotar(p) {
    return ser(p).then(function (obj) {
      var bytes = new TextEncoder().encode(JSON.stringify(obj));
      if (typeof CompressionStream === "undefined") return "p" + b64(bytes);
      return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
        .then(function (b) { return "g" + b64(new Uint8Array(b)); });
    });
  }

  /* ---------- muito grande para o link: um clique abre o endereço novo e entrega tudo ---------- */
  function pelaJanela(pac) {
    var cru = { ls: pac.ls, idb: pac.idb };
    mostrar("Your saved boards are big, so they need one click to move.",
      "<button id='b' type='button'>Move my saved things</button><a id='s' href='#'>Continue without them</a>");
    document.getElementById("s").onclick = function (e) { e.preventDefault(); ir("0"); };
    document.getElementById("b").onclick = function () {
      var w = window.open(url.href + "#edutools-migr=janela" + (hashOrig ? "~" + encodeURIComponent(hashOrig) : ""), "_blank");
      if (!w) { ir("0"); return; }
      mostrar("Moving… keep this tab open for a moment.", "");
      window.addEventListener("message", function (ev) {
        if (ev.origin !== ORIGEM || !ev.data) return;
        if (ev.data.tipo === "edutools-pronto") { try { w.postMessage({ tipo: "edutools-pacote", pacote: cru }, ORIGEM); } catch (x) {} }
        if (ev.data.tipo === "edutools-ok") { marcar(); mostrar("Done! Everything is on the new address.", "<a href='" + url.href + "'>Open Ruan Edutools</a>"); }
      });
    };
  }

  /* ---------- telas ---------- */
  function mostrar(titulo, extra) {
    var css = "html,body{margin:0;min-height:100%;background:#F3E9DA;color:#24131F;font:600 1.4rem/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
      "body{display:grid;place-items:center;text-align:center;padding:24px;box-sizing:border-box;min-height:100dvh}main{max-width:34rem}" +
      "button,main a{display:block;margin:1.2rem auto 0;font:inherit;font-size:1.25rem;padding:.9rem 1.6rem;border-radius:999px;border:0;background:#5A1F5E;color:#fff;cursor:pointer;text-decoration:none;min-height:3.2rem}" +
      "#s{background:none;color:#5A1F5E;text-decoration:underline;font-weight:400;font-size:1.05rem}button:focus-visible,a:focus-visible{outline:3px solid #5A1F5E;outline-offset:3px}" +
      "small{display:block;font-weight:400;font-size:1rem;opacity:.75;margin-top:.6rem}";
    document.title = "Ruan Edutools";
    document.body.innerHTML = "<style>" + css + "</style><main role='status'>" + titulo +
      "<small>Ruan Edutools now lives at ruanedutools.pages.dev</small>" + extra + "</main>";
  }
  function naoAchou() {
    mostrar("Page not found.", "<a href='" + NOVO + "/'>Go to Ruan Edutools</a>");
  }
})();
