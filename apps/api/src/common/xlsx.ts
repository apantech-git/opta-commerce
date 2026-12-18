import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Planilha do Excel (.xlsx) sem biblioteca: o arquivo é um ZIP com alguns XML.
 * Cada aba tem cabeçalho fixo (congelado), filtro em todas as colunas e
 * valores com tipo de verdade (reais, datas, inteiros), para somar e filtrar
 * no Excel, no Google Planilhas ou no LibreOffice sem ajustar nada.
 */

/** `code`: número sem separador de milhar (número do pedido). */
export type ColumnType = 'text' | 'code' | 'int' | 'decimal' | 'money' | 'date' | 'datetime' | 'percent';

export type Column<T> = {
  header: string;
  type?: ColumnType;
  /** Largura em caracteres (padrão: pelo tipo e pelo cabeçalho). */
  width?: number;
  /**
   * Valor da célula. `money` em centavos; `date`/`datetime` como Date;
   * `percent` como fração (0,25 = 25%). `null`/`undefined` deixam a célula vazia.
   */
  value: (row: T) => string | number | Date | null | undefined;
};

export type Sheet<T = unknown> = { name: string; columns: Column<T>[]; rows: T[] };

/** Aba pronta para `buildXlsx` (as abas de uma planilha têm linhas de tipos diferentes). */
export type AnySheet = { name: string; columns: Column<never>[]; rows: unknown[] };

export const sheet = <T>(s: Sheet<T>): AnySheet => s as unknown as AnySheet;

/** Índices dos estilos em styles.xml (cellXfs). */
const STYLE: Record<ColumnType | 'header', number> = {
  text: 0,
  header: 1,
  money: 2,
  datetime: 3,
  date: 4,
  int: 5,
  percent: 6,
  decimal: 7,
  code: 8,
};

const DEFAULT_WIDTH: Record<ColumnType, number> = { text: 22, code: 9, int: 10, decimal: 10, money: 14, date: 12, datetime: 17, percent: 10 };

/**
 * Datas no horário de Brasília. O Brasil não tem horário de verão desde 2019,
 * então o deslocamento é fixo (-3h). Excel conta dias desde 30/12/1899.
 */
const BRT_OFFSET_MS = -3 * 3_600_000;
const excelDate = (d: Date) => (d.getTime() + BRT_OFFSET_MS) / 86_400_000 + 25_569;

/** Caracteres de controle não cabem em XML; o resto é escapado. */
const xml = (s: string) =>
  s
    // oxlint-disable-next-line no-control-regex -- é exatamente o que removemos.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 0 -> A, 25 -> Z, 26 -> AA. */
function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Nome de aba: até 31 caracteres, sem : \ / ? * [ ]. */
const sheetName = (s: string) => s.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);

function cell(col: Column<never>, row: unknown, ref: string): string {
  const v = (col.value as (r: unknown) => ReturnType<Column<never>['value']>)(row);
  if (v === null || v === undefined || v === '') return '';
  const type = col.type ?? 'text';
  if (type === 'text' || typeof v === 'string') {
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  }
  let n: number;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    n = excelDate(v);
  } else {
    n = type === 'money' ? v / 100 : v;
  }
  if (!Number.isFinite(n)) return '';
  return `<c r="${ref}" s="${STYLE[type]}"><v>${n}</v></c>`;
}

function sheetXml(sheet: AnySheet): string {
  const cols = sheet.columns;
  const last = colName(cols.length - 1);
  const widths = cols
    .map((c, i) => {
      const w = c.width ?? Math.max(DEFAULT_WIDTH[c.type ?? 'text'], Math.min(40, c.header.length + 2));
      return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
    })
    .join('');
  const header = `<row r="1">${cols
    .map((c, i) => `<c r="${colName(i)}1" t="inlineStr" s="${STYLE.header}"><is><t>${xml(c.header)}</t></is></c>`)
    .join('')}</row>`;
  const body = sheet.rows
    .map((row, r) => {
      const n = r + 2;
      return `<row r="${n}">${cols.map((c, i) => cell(c, row, `${colName(i)}${n}`)).join('')}</row>`;
    })
    .join('');
  const lastRow = Math.max(1, sheet.rows.length + 1);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${last}${lastRow}"/>` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths}</cols>` +
    `<sheetData>${header}${body}</sheetData>` +
    `<autoFilter ref="A1:${last}${lastRow}"/>` +
    '</worksheet>'
  );
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="4">' +
  '<numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/>' +
  '<numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ hh:mm"/>' +
  '<numFmt numFmtId="166" formatCode="dd/mm/yyyy"/>' +
  '<numFmt numFmtId="167" formatCode="0.0"/>' +
  '</numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFEBEAE6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FF9A9992"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="9">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

/** Monta o .xlsx com as abas na ordem dada. */
export function buildXlsx(sheets: AnySheet[], meta: { title?: string; author?: string } = {}): Buffer {
  if (!sheets.length) throw new Error('A planilha precisa de pelo menos uma aba.');
  const names = new Set<string>();
  const unique = sheets.map((s) => {
    let name = sheetName(s.name);
    for (let k = 2; names.has(name); k++) name = sheetName(`${s.name.slice(0, 27)} ${k}`);
    names.add(name);
    return name;
  });

  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        '</Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '</Relationships>',
    ],
    [
      'docProps/core.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${xml(meta.title ?? '')}</dc:title><dc:creator>${xml(meta.author ?? 'Opta Commerce')}</dc:creator>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created>` +
        '</cp:coreProperties>',
    ],
    [
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${unique.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        // O filtro de cada aba precisa deste nome definido para o Excel reconhecer.
        `<definedNames>${sheets
          .map((s, i) => {
            const last = colName(s.columns.length - 1);
            const rows = Math.max(1, s.rows.length + 1);
            return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(unique[i]!.replace(/'/g, "''"))}'!$A$1:$${last}$${rows}</definedName>`;
          })
          .join('')}</definedNames>` +
        '</workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        '</Relationships>',
    ],
    ['xl/styles.xml', STYLES_XML],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files.map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8') })));
}

/** ZIP mínimo (deflate, sem ZIP64): o bastante para uma planilha de até alguns milhões de células. */
function zip(entries: { name: string; data: Buffer }[]): Buffer {
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const packed = deflateRawSync(e.data, { level: 6 });
    const crc = crc32(e.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versão para extrair
    local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // feito por
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + packed.length;
  }

  const centralSize = centrals.reduce((t, b) => t + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}
