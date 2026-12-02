// Genera docs/Informe_EVA4_PetCare.docx a partir de docs/INFORME_EVA4.md.
// Las capturas se toman de la carpeta evidencias/ (raíz del proyecto) por su código:
//   E05.png, E16.jpg, E21-1.png, E21-2.png ...  (varias por evidencia se ordenan por nombre)
// Las evidencias sin imagen quedan con un recuadro "Pegar aquí la captura".
//
// Uso:  node docs/tools/generar_informe_docx.js   (requiere los paquetes npm "docx" e "image-size")
"use strict";

const fs = require("fs");
const path = require("path");
const sizeOf = require("image-size");
const {
    AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun,
    LevelFormat, Packer, PageBreak, PageNumber, Paragraph, ShadingType, Table, TableCell, TableOfContents,
    TableRow, TextRun, WidthType,
} = require("docx");

const ROOT = path.resolve(__dirname, "..", "..");
const MD = path.join(ROOT, "docs", "INFORME_EVA4.md");
const EVID_DIR = path.join(ROOT, "evidencias");
const OUT = path.join(ROOT, "docs", "Informe_EVA4_PetCare.docx");

const FONT = "Calibri";
const MONO = "Consolas";
const GREEN = "174A2A";
const BROWN = "6B4426";
const LIGHT = "E3EFE0";
const PAGE_W = 11906, MARGIN = 1134;            // A4, márgenes de 2 cm
const CONTENT_W = PAGE_W - 2 * MARGIN;          // 9638 DXA
const MAX_IMG_W = 620, MAX_IMG_H = 760;          // píxeles a 96 ppp (~16,4 × 20 cm)

// ---------- Texto en línea: **negrita**, `código`, [enlace](url), _cursiva_ ----------
function inline(text, base = {}) {
    const runs = [];
    // Cursiva con *texto* o _texto_; el guion bajo solo cuenta fuera de palabras (URL, nombres_de_archivo).
    const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|(?<![\w*])\*([^*\s][^*]*)\*(?!\*)|(?<![\w])_([^_]+)_(?![\w]))/g;
    let last = 0, m;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) runs.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }));
        if (m[2] !== undefined) runs.push(...inline(m[2], { ...base, bold: true }));
        else if (m[3] !== undefined) runs.push(new TextRun({ text: m[3], font: MONO, size: 18, ...base,
            ...(base.color === "FFFFFF" ? {} : { shading: { type: ShadingType.CLEAR, fill: "F1F4F0", color: "auto" } }) }));
        else if (m[4] !== undefined) runs.push(new ExternalHyperlink({ link: m[5], children: [new TextRun({ text: m[4], font: FONT, style: "Hyperlink", ...base })] }));
        else if (m[6] !== undefined || m[7] !== undefined) runs.push(new TextRun({ text: m[6] ?? m[7], font: FONT, italics: true, ...base }));
        last = re.lastIndex;
    }
    if (last < text.length) runs.push(new TextRun({ text: text.slice(last), font: FONT, ...base }));
    return runs;
}

function para(text, opts = {}) {
    return new Paragraph({ children: inline(text, opts.run || {}), spacing: { after: 120, line: 276 }, ...opts.paragraph });
}

// ---------- Tablas ----------
function splitRow(line) {
    return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
}
function table(rows) {
    const header = rows[0];
    const body = rows.slice(1);
    const n = header.length;
    // Ancho de columna proporcional al texto más largo (con mínimos razonables).
    const lens = header.map((_, i) => Math.max(...rows.map((r) => (r[i] || "").replace(/[*`]/g, "").length), 4));
    const weights = lens.map((l) => Math.min(Math.max(l, 8), 60));
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => Math.floor((w / total) * CONTENT_W));
    widths[n - 1] += CONTENT_W - widths.reduce((a, b) => a + b, 0);
    const border = { style: BorderStyle.SINGLE, size: 4, color: "C8D3C6" };
    const borders = { top: border, bottom: border, left: border, right: border };
    const cell = (text, i, isHeader) => new TableCell({
        width: { size: widths[i], type: WidthType.DXA },
        borders,
        shading: isHeader ? { type: ShadingType.CLEAR, fill: GREEN, color: "auto" } : undefined,
        margins: { top: 60, bottom: 60, left: 90, right: 90 },
        children: [new Paragraph({ children: inline(text, isHeader ? { bold: true, color: "FFFFFF", size: 19 } : { size: 19 }) })],
    });
    return new Table({
        width: { size: CONTENT_W, type: WidthType.DXA },
        columnWidths: widths,
        rows: [
            new TableRow({ tableHeader: true, children: header.map((t, i) => cell(t, i, true)) }),
            ...body.map((r) => new TableRow({ children: header.map((_, i) => cell(r[i] || "", i, false)) })),
        ],
    });
}

// ---------- Bloques de código ----------
function codeBlock(lines) {
    return lines.map((l, i) => new Paragraph({
        children: [new TextRun({ text: l.length ? l : " ", font: MONO, size: 16 })],
        shading: { type: ShadingType.CLEAR, fill: "F3F6F1", color: "auto" },
        border: {
            left: { style: BorderStyle.SINGLE, size: 12, color: GREEN, space: 6 },
            ...(i === 0 ? { top: { style: BorderStyle.SINGLE, size: 2, color: "DCE4D9", space: 2 } } : {}),
            ...(i === lines.length - 1 ? { bottom: { style: BorderStyle.SINGLE, size: 2, color: "DCE4D9", space: 2 } } : {}),
        },
        spacing: { after: i === lines.length - 1 ? 160 : 0, line: 240 },
        keepLines: true,
    }));
}

// ---------- Markdown → elementos ----------
let listInstance = 0;
function convert(md) {
    const out = [];
    const lines = md.split(/\r?\n/);
    let i = 0;
    // Se omite el encabezado del .md (va en la portada) hasta la primera sección "## ".
    while (i < lines.length && !lines[i].startsWith("## ")) i++;
    while (i < lines.length) {
        const line = lines[i];
        if (line.startsWith("```")) {
            const code = [];
            i++;
            while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
            i++;
            out.push(...codeBlock(code));
            continue;
        }
        if (line.startsWith("## ")) {
            out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: inline(line.slice(3)) }));
        } else if (line.startsWith("### ")) {
            out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: inline(line.slice(4)) }));
        } else if (line.trim().startsWith("|")) {
            const rows = [];
            while (i < lines.length && lines[i].trim().startsWith("|")) {
                if (!/^\s*\|?\s*:?-{3,}/.test(lines[i])) rows.push(splitRow(lines[i]));
                i++;
            }
            out.push(table(rows), new Paragraph({ children: [], spacing: { after: 80 } }));
            continue;
        } else if (/^\s*- /.test(line)) {
            const level = Math.min(Math.floor(line.match(/^\s*/)[0].length / 2), 1);
            out.push(new Paragraph({ numbering: { reference: "bullets", level }, children: inline(line.replace(/^\s*- /, "")), spacing: { after: 60 } }));
        } else if (/^\d+\. /.test(line)) {
            if (i === 0 || !/^\d+\. /.test(lines[i - 1])) listInstance++;
            out.push(new Paragraph({ numbering: { reference: "numbers", level: 0, instance: listInstance }, children: inline(line.replace(/^\d+\. /, "")), spacing: { after: 60 } }));
        } else if (line.startsWith("> ")) {
            out.push(new Paragraph({
                children: inline(line.slice(2), { italics: true, color: "3D4A40" }),
                border: { left: { style: BorderStyle.SINGLE, size: 18, color: BROWN, space: 8 } },
                indent: { left: 240 }, spacing: { after: 160 },
            }));
        } else if (line.trim() === "---" || line.trim() === "") {
            // separadores y líneas en blanco
        } else {
            out.push(para(line));
        }
        i++;
    }
    return out;
}

// ---------- Evidencias ----------
function evidenceRows(md) {
    const start = md.indexOf("## 1. Índice de evidencias");
    const block = md.slice(start).split(/\r?\n/).filter((l) => /^\|\s*E\d{2}/.test(l));
    return block.map((l) => {
        const [code, name, shows, crit] = splitRow(l);
        return { code, name, shows, crit };
    });
}
function imagesFor(code) {
    if (!fs.existsSync(EVID_DIR)) return [];
    return fs.readdirSync(EVID_DIR)
        .filter((f) => new RegExp(`^${code}(?![0-9])`, "i").test(f) && /\.(png|jpe?g)$/i.test(f))
        .sort((a, b) => a.localeCompare(b, "es", { numeric: true }))
        .map((f) => path.join(EVID_DIR, f));
}
function imageParagraph(file) {
    const data = fs.readFileSync(file);
    const dim = sizeOf(data);
    const scale = Math.min(1, MAX_IMG_W / dim.width, MAX_IMG_H / dim.height);
    return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 80, after: 60 },
        children: [new ImageRun({
            type: dim.type === "jpg" ? "jpg" : "png",
            data,
            transformation: { width: Math.round(dim.width * scale), height: Math.round(dim.height * scale) },
            altText: { title: path.basename(file), description: path.basename(file), name: path.basename(file) },
        })],
    });
}
function placeholder(ev) {
    const dashed = { style: BorderStyle.DASHED, size: 8, color: BROWN };
    return new Table({
        width: { size: CONTENT_W, type: WidthType.DXA },
        columnWidths: [CONTENT_W],
        rows: [new TableRow({ children: [new TableCell({
            width: { size: CONTENT_W, type: WidthType.DXA },
            borders: { top: dashed, bottom: dashed, left: dashed, right: dashed },
            shading: { type: ShadingType.CLEAR, fill: "FBF7F2", color: "auto" },
            margins: { top: 600, bottom: 600, left: 200, right: 200 },
            children: [
                new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `Pegar aquí la captura ${ev.code}`, font: FONT, bold: true, color: BROWN })] }),
                new Paragraph({ alignment: AlignmentType.CENTER, children: inline(ev.shows, { size: 18, color: "6B6B6B" }) }),
            ],
        })] })],
    });
}
function evidenceAnnex(rows) {
    const out = [
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: "Anexo A. Evidencias", font: FONT })] }),
        para("Cada evidencia corresponde al índice de la sección 1 y muestra una configuración o un resultado verificable."),
    ];
    let withImages = 0;
    rows.forEach((ev, idx) => {
        const files = imagesFor(ev.code);
        if (files.length) withImages++;
        if (idx > 0) out.push(new Paragraph({ children: [], spacing: { after: 120 } }));
        out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, children: inline(`${ev.code} · ${ev.name}`) }));
        out.push(new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [
            new TextRun({ text: "Muestra: ", bold: true, font: FONT, size: 20 }), ...inline(ev.shows, { size: 20 }),
            new TextRun({ text: `   ·   Criterio: ${ev.crit}`, font: FONT, size: 20, color: "6B6B6B" }),
        ] }));
        if (files.length) {
            files.forEach((f, k) => {
                out.push(imageParagraph(f));
                out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [
                    new TextRun({ text: `Figura ${ev.code}${files.length > 1 ? `.${k + 1}` : ""}: ${ev.name}`, font: FONT, italics: true, size: 18, color: "56645A" }),
                ] }));
            });
        } else {
            out.push(placeholder(ev));
        }
    });
    return { out, withImages };
}

// ---------- Portada ----------
function cover() {
    const line = (label, value) => new Paragraph({ spacing: { after: 80 }, children: [
        new TextRun({ text: `${label}: `, bold: true, font: FONT, size: 24, color: GREEN }), ...inline(value, { size: 24 }),
    ] });
    return [
        new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: "INFORME TÉCNICO", font: FONT, size: 28, bold: true, color: BROWN, characterSpacing: 40 })] }),
        new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: "Evaluación N.º 4 · Programación Backend", font: FONT, size: 44, bold: true, color: GREEN })] }),
        new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: "Aplicación API RESTful: arquitectura AWS, integración y seguridad", font: FONT, size: 28, color: "3D4A40" })] }),
        new Paragraph({
            border: { top: { style: BorderStyle.SINGLE, size: 12, color: GREEN, space: 12 } },
            spacing: { after: 160 },
            children: [new TextRun({ text: "PetCare · Veterinaria San Francisco (Proyecto 1)", font: FONT, size: 30, bold: true })],
        }),
        line("Estudiante", "Ignacio Aqueveque"),
        line("Asignatura", "Programación Backend · INACAP"),
        line("Repositorio", "[github.com/Ghostedrk/Veterinaria_eva3_bckend](https://github.com/Ghostedrk/Veterinaria_eva3_bckend)"),
        line("Frontend", "[http://100.28.58.152/](http://100.28.58.152/)"),
        line("API (API Gateway)", "[https://jsfeops7o5.execute-api.us-east-1.amazonaws.com/api/](https://jsfeops7o5.execute-api.us-east-1.amazonaws.com/api/salud/)"),
        line("Panel y Django Admin", "[https://petcare-sfvet.duckdns.org/admin/](https://petcare-sfvet.duckdns.org/admin/)"),
        line("Fecha", new Date().toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })),
        new Paragraph({ children: [new PageBreak()] }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: "Contenido", font: FONT })] }),
        new TableOfContents("Contenido", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({ spacing: { before: 120 }, children: [new TextRun({ text: "Si el índice aparece vacío, haz clic derecho sobre él y elige «Actualizar campos».", font: FONT, italics: true, size: 18, color: "6B6B6B" })] }),
        new Paragraph({ children: [new PageBreak()] }),
    ];
}

// ---------- Documento ----------
const md = fs.readFileSync(MD, "utf8");
const body = convert(md);
const { out: annex, withImages } = evidenceAnnex(evidenceRows(md));

const doc = new Document({
    creator: "PetCare",
    title: "Informe técnico EVA 4 · PetCare",
    features: { updateFields: true },
    styles: {
        default: { document: { run: { font: FONT, size: 22 } } },
        paragraphStyles: [
            { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
              run: { font: FONT, size: 32, bold: true, color: GREEN },
              paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0,
                           border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LIGHT, space: 4 } } } },
            { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
              run: { font: FONT, size: 26, bold: true, color: BROWN },
              paragraph: { spacing: { before: 240, after: 100 }, keepNext: true, outlineLevel: 1 } },
        ],
    },
    numbering: {
        config: [
            { reference: "bullets", levels: [
                { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } },
                { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 270 } } } },
            ] },
            { reference: "numbers", levels: [
                { level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } },
            ] },
        ],
    },
    sections: [{
        properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
            new TextRun({ text: "PetCare · Informe técnico EVA 4", font: FONT, size: 16, color: "8A968C" }),
        ] })] }) },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
            new TextRun({ children: ["Página ", PageNumber.CURRENT, " de ", PageNumber.TOTAL_PAGES], font: FONT, size: 16, color: "8A968C" }),
        ] })] }) },
        children: [...cover(), ...body, ...annex],
    }],
});

Packer.toBuffer(doc).then((buffer) => {
    fs.writeFileSync(OUT, buffer);
    const total = evidenceRows(md).length;
    console.log(`Informe generado: ${OUT}`);
    console.log(`Evidencias con captura: ${withImages} de ${total}. Carpeta de capturas: ${EVID_DIR}`);
});
