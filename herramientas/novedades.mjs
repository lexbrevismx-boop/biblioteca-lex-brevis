// Revisión diaria: Diario Oficial de la Federación (datos abiertos) y tesis recientes del Semanario Judicial de la Federación.
// Sólo guarda título, dependencia, fecha y número de cada nota; el texto se lee en el sitio oficial.
import fs from "node:fs";

const OUT = "novedades/novedades.json";
const UA = { "User-Agent": "BibliotecaLexBrevis/1.0 (+https://github.com/lexbrevismx-boop/biblioteca-lex-brevis; lexbrevis.mx@gmail.com)" };
const lee = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
export const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
const hoyMX = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const masDias = (f, n) => new Date(Date.parse(f + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const RUIDO = /codigo de conducta|licitacion|convenio (especifico|modificatorio|de coordinacion|marco|de colaboracion|de asignacion)|asociacion religiosa|abstenerse de aceptar propuestas|tipo de cambio|tasas? de interes|se expropia|estructura organica|vacante|subsidio/;
const INHABIL = /dias? inhabiles|suspension de labores|cerrara sus puertas/;
const REGLAS = [
  ["Laboral", /salarios? minimos?|ley federal del trabajo|secretaria del trabajo|instituto mexicano del seguro social|seguro social|infonavit|fondo nacional de la vivienda para los trabajadores|contrato.ley|centro federal de conciliacion|tribunales? laborales|justicia laboral|en materia (de trabajo|laboral)|unidad de medida y actualizacion/],
  ["Amparo y constitucional", /accion(es)? de inconstitucionalidad|controversia constitucional|declaratoria general de inconstitucionalidad|constitucion politica de los estados unidos mexicanos|ley de amparo|suprema corte|organo de administracion judicial|tribunal de disciplina judicial|tribunales? colegiados?|juzgados? de distrito/],
  ["Civil y familiar", /codigo civil|procedimientos civiles|ninas, ninos y adolescentes|registro civil|pension(es)? alimenticia|obligaciones alimentarias|adopcion/],
  ["Mercantil", /codigo de comercio|sociedades mercantiles|concursos mercantiles|titulos y operaciones de credito|propiedad industrial|proteccion al consumidor|procuraduria federal del consumidor/],
  ["Fiscal y administrativo", /miscelanea fiscal|codigo fiscal|impuesto|servicio de administracion tributaria|tribunal federal de justicia administrativa|procedimiento (contencioso )?administrativo|unidad de medida y actualizacion|ley aduanera/],
  ["Penal", /codigo penal|procedimientos penales|ejecucion penal|delincuencia organizada|justicia penal para adolescentes/],
];
const ES_REFORMA = /\b(se )?(reforman?|adicionan?|derogan?|expiden?|abrogan?)\b/;
export function materias(t, dep) {
  const a = norm(t), b = norm(dep);
  if (RUIDO.test(a)) return [];
  const judicial = /suprema corte|judicial|tribunal|conciliacion/.test(b);
  if (INHABIL.test(a) && !judicial) return [];
  const m = REGLAS.filter(([, re]) => re.test(a) || re.test(b)).map(([n]) => n);
  if (/^decreto/.test(a) && ES_REFORMA.test(a) && /\b(ley|codigo|constitucion)\b/.test(a)) m.push("Legislación");
  return m;
}
// Leyes de la biblioteca que se reforman en el Diario Oficial (las estatales se publican en sus propias gacetas).
const FEDERALES = [["lft", /ley federal del trabajo/], ["lamp", /ley de amparo/], ["cnpcf", /codigo nacional de procedimientos civiles y familiares/], ["cpeum", /constitucion politica de los estados unidos mexicanos/]];
export function reformadas(t) {
  const a = norm(t);
  if (!/^decreto/.test(a) || !ES_REFORMA.test(a)) return [];
  // «Ley … reglamentaria de los artículos … de la Constitución» no es una reforma constitucional.
  const b = a.replace(/reglamentaria?s? de(l| la| las| los)?[^;]*?constitucion politica de los estados unidos mexicanos/g, "");
  return FEDERALES.filter(([, re]) => re.test(b)).map(([c]) => c);
}

async function dof(prev, desde, hasta) {
  const notas = new Map((prev.dof || []).map((n) => [n.c, n]));
  const reformas = new Map((prev.reformas || []).map((r) => [r.c, r]));
  let ok = 0, mal = 0, error = "";
  for (let f = desde; f <= hasta; f = masDias(f, 1)) {
    const [y, m, d] = f.split("-");
    try {
      const r = await fetch(`https://sidof.segob.gob.mx/dof/sidof/notas/${d}-${m}-${y}`, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      for (const n of [...(j.NotasMatutinas || []), ...(j.NotasVespertinas || []), ...(j.NotasExtraordinarias || [])]) {
        if (!n.titulo || n.codOrgaUno === "AV" || n.tipoNota === "AVISO") continue;
        const t = n.titulo.replace(/\s+/g, " ").trim(), dep = n.codOrgaDos || n.nombreCodOrgaUno || "";
        notas.set(n.codNota, { c: n.codNota, f, t, d: dep, m: materias(t, dep) });
        const cl = reformadas(t);
        if (cl.length) reformas.set(n.codNota, { c: n.codNota, f, t, leyes: cl });
      }
      ok++;
    } catch (e) { mal++; error = String(e.cause?.code || e.message || e); if (mal >= 4 && !ok) break; }
    await espera(400);
  }
  const lim = masDias(hasta, -45);
  return { ok, mal, error, dof: [...notas.values()].filter((n) => n.f >= lim).sort((a, b) => (a.f < b.f ? 1 : a.f > b.f ? -1 : a.c - b.c)), reformas: [...reformas.values()] };
}

// Tesis recientes: servicio público de búsqueda del Semanario. El texto se consulta aparte, al abrir cada tesis.
const SJF = "https://sjf2.scjn.gob.mx/services/sjftesismicroservice/api/public/tesis";
const limpia = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
async function pagina(n, size) {
  const c = (name, value) => ({ name, value, allSelected: false, visible: false, isMatrix: false });
  const r = await fetch(`${SJF}?page=${n}&size=${size}`, {
    method: "POST", headers: { ...UA, "Content-Type": "application/json", Accept: "application/json, */*" }, signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ classifiers: [c("idEpoca", ["210"]), c("tipoDocumento", ["1"])], searchTerms: [], bFacet: false, ius: [], idApp: "SJFAPP2020", lbSearch: [], filterExpression: "" }),
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
async function tesis(prev) {
  const lista = new Map((prev.tesis?.lista || []).map((t) => [t.i, t])), antes = lista.size;
  let error = "";
  try {
    const a = await pagina(0, 50), docs = [...(a.documents || [])], ult = Math.ceil((a.total || 0) / 50) - 1;
    console.log("semanario total", a.total, "primeras", docs.slice(0, 3).map((d) => [d.ius, d.fechaPublicacion]), "campos", Object.keys(docs[0] || {}).join());
    if (ult > 0) { await espera(800); const z = await pagina(ult, 50); console.log("ultimas", (z.documents || []).slice(-3).map((d) => [d.ius, d.fechaPublicacion])); docs.push(...(z.documents || [])); }
    for (const d of docs) {
      const f = new Date(d.fechaPublicacion || NaN);
      if (!d.ius || !d.rubro) continue;
      lista.set(Number(d.ius), { i: Number(d.ius), r: limpia(d.rubro), c: d.claveTesis || "", n: d.instancia || d.sala || "", j: Number(d.ta_tj) === 1 ? 1 : 0, m: limpia(d.materias).split(/\s*,\s*/).filter(Boolean), f: isNaN(f) ? "" : f.toISOString().slice(0, 10) });
    }
  } catch (e) { error = String(e.cause?.code || e.message || e); }
  return { nuevas: lista.size - antes, error, lista: [...lista.values()].sort((a, b) => b.i - a.i).slice(0, 200) };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const prev = lee(OUT, {}), hoy = hoyMX();
  const desde = prev.dof?.length ? [masDias(hoy, -7), masDias(prev.dofHasta || hoy, 1)].sort()[0] : masDias(hoy, -75);
  const D = await dof(prev, desde, hoy), T = await tesis(prev);
  // Una reforma deja de avisarse cuando la biblioteca ya tiene el texto con esa fecha o una posterior.
  const vig = Object.fromEntries(lee("leyes/indice.json", []).map((l) => [l.clave, l.reforma || ""]));
  const reformas = D.reformas.map((r) => ({ ...r, leyes: r.leyes.filter((c) => (vig[c] || "") < r.f) })).filter((r) => r.leyes.length).sort((a, b) => (a.f < b.f ? 1 : -1));
  const out = {
    revisado: new Date().toISOString(), dofHasta: D.ok && !D.mal ? hoy : prev.dofHasta || "",
    estado: { dof: D.ok ? (D.mal ? "parcial: " + D.error : "ok") : "error: " + D.error, tesis: T.error ? "error: " + T.error : "ok" },
    dof: D.dof, reformas, tesis: { lista: T.lista },
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(out.estado, "notas", out.dof.length, "relevantes", out.dof.filter((n) => n.m.length).length, "reformas", reformas.length, "tesis nuevas", T.nuevas, "total", T.lista.length);
}
