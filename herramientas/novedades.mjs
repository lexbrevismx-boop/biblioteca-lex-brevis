// Revisión diaria: Diario Oficial de la Federación (datos abiertos) y tesis nuevas de la Suprema Corte (Repositorio).
// Sólo guarda título, dependencia, fecha y número de cada nota; el texto se lee en el sitio oficial.
import fs from "node:fs";

const OUT = "novedades/novedades.json", DIR = "novedades/tesis";
const UA = { "User-Agent": "BibliotecaLexBrevis/1.0 (+https://github.com/lexbrevismx-boop/biblioteca-lex-brevis; lexbrevis.mx@gmail.com)", Accept: "application/json" };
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

const MES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
export const fechaPub = (s) => { const m = /publicó el \S+ (\d{1,2}) de (\S+) de (\d{4})/.exec(s || ""); return m && MES[m[2]] ? `${m[3]}-${String(MES[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
const CAMPOS = ["idTesis", "rubro", "texto", "precedentes", "epoca", "instancia", "organoJuris", "fuente", "tesis", "tipoTesis", "localizacion", "anio", "mes", "notaPublica", "materias"];
async function tesis(prev) {
  const p = prev.tesis || {}; const lista = new Map((p.lista || []).map((t) => [t.i, t]));
  let id = (p.ultimo || 2033095) + 1, ultimo = p.ultimo || 2033095, huecos = 0, nuevas = 0, error = "";
  for (let k = 0; k < 260 && huecos < 25; k++, id++) {
    try {
      const r = await fetch(`https://bicentenario.scjn.gob.mx/repositorio-scjn/api/v1/tesis/${id}`, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (r.status === 403 || r.status === 429) { error = "HTTP " + r.status; break; } // Si la Corte no lo permite, no se insiste.
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (!j || String(j.idTesis) !== String(id) || !j.texto) { huecos++; await espera(300); continue; }
      huecos = 0; ultimo = id; nuevas++;
      fs.writeFileSync(`${DIR}/${id}.json`, JSON.stringify(Object.fromEntries(CAMPOS.map((c) => [c, j[c] ?? ""]))));
      lista.set(id, { i: id, r: j.rubro, c: j.tesis || "", n: j.instancia || "", e: j.epoca || "", j: /jurisprudencia/i.test(j.tipoTesis || "") ? 1 : 0, m: Array.isArray(j.materias) ? j.materias : [], f: fechaPub(j.notaPublica) });
    } catch (e) { error = String(e.cause?.code || e.message || e); break; }
    await espera(350);
  }
  return { ultimo, nuevas, error, lista: [...lista.values()].sort((a, b) => b.i - a.i).slice(0, 200) };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  fs.mkdirSync(DIR, { recursive: true });
  const prev = lee(OUT, {}), hoy = hoyMX();
  const desde = prev.dof?.length ? [masDias(hoy, -7), masDias(prev.dofHasta || hoy, 1)].sort()[0] : masDias(hoy, -75);
  const D = await dof(prev, desde, hoy), T = await tesis(prev);
  // Una reforma deja de avisarse cuando la biblioteca ya tiene el texto con esa fecha o una posterior.
  const vig = Object.fromEntries(lee("leyes/indice.json", []).map((l) => [l.clave, l.reforma || ""]));
  const reformas = D.reformas.map((r) => ({ ...r, leyes: r.leyes.filter((c) => (vig[c] || "") < r.f) })).filter((r) => r.leyes.length).sort((a, b) => (a.f < b.f ? 1 : -1));
  const out = {
    revisado: new Date().toISOString(), dofHasta: D.ok && !D.mal ? hoy : prev.dofHasta || "",
    estado: { dof: D.ok ? (D.mal ? "parcial: " + D.error : "ok") : "error: " + D.error, tesis: T.error ? "error: " + T.error : "ok" },
    dof: D.dof, reformas, tesis: { ultimo: T.ultimo, lista: T.lista },
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.log(out.estado, "notas", out.dof.length, "relevantes", out.dof.filter((n) => n.m.length).length, "reformas", reformas.length, "tesis nuevas", T.nuevas, "total", T.lista.length);
}
