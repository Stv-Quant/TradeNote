// Base de conocimiento de eventos económicos: descripción en español y categoría.
// La categoría decide la reacción típica de cada activo cuando el dato "sale arriba"
// (por encima de la predicción). Es el escenario de manual, no una reacción garantizada.
//
// Vector de reacción ante "sale arriba", para la divisa del evento:
//   [acciones, bonos (precio), divisa, oro, materias primas]
//   1 = sube, -1 = baja, 0 = sin sesgo claro
export const CATS = {
  growth:    { label: 'Actividad / crecimiento', v: [1, -1, 1, -1, 1] },
  inflation: { label: 'Inflación', v: [-1, -1, 1, -1, 1] },
  rate:      { label: 'Tasa de interés', v: [-1, -1, 1, -1, -1] },
  laborInv:  { label: 'Desempleo (más alto = peor)', v: [-1, 1, -1, 1, -1] },
  housing:   { label: 'Vivienda', v: [1, -1, 1, -1, 0] },
  oilInv:    { label: 'Inventarios de crudo (más alto = petróleo baja)', v: [0, 0, 0, 0, -1] },
  none:      { label: 'Sin dirección (discurso, minutas, subasta, feriado)', v: null },
};

const KB = [
  // --- inflación
  [/core pce/i, 'inflation', 'Medida de inflación favorita de la Fed, sin alimentos ni energía.'],
  [/pce price/i, 'inflation', 'Inflación del gasto de consumo personal; referencia clave de la Fed.'],
  [/core cpi/i, 'inflation', 'Inflación al consumidor sin alimentos ni energía: mide la presión de fondo.'],
  [/\bcpi\b|consumer price/i, 'inflation', 'Variación de precios al consumidor; mueve expectativas de tasas.'],
  [/\bhicp\b/i, 'inflation', 'Inflación armonizada de la eurozona; guía al BCE.'],
  [/core ppi|\bppi\b|producer price/i, 'inflation', 'Precios al productor: adelanta presiones de inflación al consumidor.'],
  [/inflation expectations/i, 'inflation', 'Ánimo de los hogares y sus expectativas de inflación a 1 y 5–10 años.'],
  [/employment cost index/i, 'inflation', 'Costo laboral trimestral; presión salarial sobre la inflación.'],
  [/average hourly earnings|wage/i, 'inflation', 'Crecimiento salarial: presión de inflación vía el mercado laboral.'],
  [/import price|export price/i, 'inflation', 'Precios de importación/exportación; inflación importada.'],
  [/gdp price index|gdp deflator/i, 'inflation', 'Deflactor del PIB: inflación de toda la economía.'],
  [/tokyo core cpi|national core cpi/i, 'inflation', 'Inflación japonesa sin alimentos frescos; guía al BoJ.'],

  // --- tasas y bancos centrales
  [/federal funds rate|fomc statement/i, 'rate', 'Decisión de tasa de la Reserva Federal. El evento más importante del calendario.'],
  [/rate statement|cash rate|official bank rate|main refinancing|policy rate|interest rate decision|overnight rate|monetary policy statement/i, 'rate', 'Decisión de tasa del banco central: mueve divisa, bonos y bolsa de inmediato.'],
  [/minutes/i, 'none', 'Minutas de la última reunión del banco central: el tono importa más que el número.'],
  [/speaks|speech|testifies|press conference|panel discussion|remarks/i, 'none', 'Discurso de un miembro de banco central o gobierno: la reacción depende del tono (halcón o paloma).'],
  [/bond auction|auction/i, 'none', 'Subasta de bonos: demanda débil sube rendimientos.'],
  [/bank holiday|holiday/i, 'none', 'Feriado: mercado con menos liquidez en esa divisa.'],

  // --- empleo
  [/non-farm|nonfarm/i, 'growth', 'Empleos creados fuera del sector agrícola (NFP). Alta volatilidad en USD, oro e índices.'],
  [/adp/i, 'growth', 'Empleo privado según ADP; anticipa el NFP.'],
  [/employment change|jobs|job openings|jolts/i, 'growth', 'Creación de empleo / vacantes: termómetro del mercado laboral.'],
  [/unemployment claims|jobless claims|claimant count/i, 'laborInv', 'Solicitudes de subsidio por desempleo; más alto = mercado laboral más débil.'],
  [/unemployment rate/i, 'laborInv', 'Tasa de desempleo; más alta = economía más débil.'],

  // --- actividad
  [/advance gdp|prelim gdp|final gdp|\bgdp\b/i, 'growth', 'Producto interno bruto: la medida más amplia de actividad económica.'],
  [/ism services|services pmi|non-manufacturing/i, 'growth', 'Índice de gerentes de compras de servicios; >50 = expansión.'],
  [/ism manufacturing|manufacturing pmi|\bpmi\b/i, 'growth', 'Índice de gerentes de compras manufacturero; >50 = expansión.'],
  [/core retail sales|retail sales/i, 'growth', 'Ventas minoristas: pulso del consumo de los hogares.'],
  [/consumer sentiment|consumer confidence|uom/i, 'growth', 'Ánimo de los hogares y sus expectativas de inflación a 1 y 5–10 años.'],
  [/business confidence|ifo|zew|tankan|economic sentiment|nfib/i, 'growth', 'Confianza empresarial: anticipa inversión y contratación.'],
  [/industrial production|manufacturing production|capacity utilization/i, 'growth', 'Producción industrial: actividad de fábricas, minas y servicios públicos.'],
  [/durable goods/i, 'growth', 'Pedidos de bienes duraderos: inversión de empresas y consumo grande.'],
  [/factory orders/i, 'growth', 'Pedidos de fábrica: demanda de bienes manufacturados.'],
  [/philly fed|empire state|richmond|kansas city|chicago pmi|dallas fed/i, 'growth', 'Encuesta manufacturera regional de la Fed; anticipa el ISM.'],
  [/trade balance|current account|goods trade/i, 'growth', 'Balanza comercial: exportaciones menos importaciones.'],
  [/personal spending|personal income/i, 'growth', 'Ingreso y gasto personal de los hogares.'],
  [/leading index|cb leading/i, 'growth', 'Indicador adelantado: anticipa el ciclo económico.'],
  [/business inventories|wholesale inventories/i, 'growth', 'Inventarios de empresas: componente del PIB.'],

  // --- vivienda
  [/building permits|housing starts|home sales|pending home|existing home|new home|hpi|house price|nahb/i, 'housing', 'Mercado inmobiliario: sensible a las tasas de interés.'],

  // --- energía
  [/crude oil inventories|natural gas storage/i, 'oilInv', 'Inventarios semanales de energía en EE.UU.; más inventario presiona el precio a la baja.'],
];

export function classify(title) {
  for (const [re, cat, desc] of KB) if (re.test(title)) return { cat, desc };
  return { cat: 'none', desc: 'Indicador económico. Sin escenario típico definido: compara el dato con la predicción.' };
}

export function tagOf(title) {
  if (/^revised|revised/i.test(title)) return 'revisado';
  if (/prelim|flash|advance/i.test(title)) return 'preliminar';
  if (/final/i.test(title)) return 'final';
  return '';
}

// Divisas que afectan materias primas por canal de demanda
const COMMODITY_LINKED = { CNY: 1, AUD: 1, CAD: 1, NZD: 1 };

// Devuelve las reacciones para "sale arriba" en las 5 columnas:
// [acciones, bonos, divisa, oro, materias primas]
export function reactions(cat, currency) {
  const base = CATS[cat]?.v;
  if (!base) return null;
  const [acc, bon, fx, gold, cmd] = base;
  if (currency === 'USD') return [acc, bon, fx, gold, cmd];
  // otras divisas: el oro casi no reacciona; materias primas solo si esa economía las mueve
  const c = COMMODITY_LINKED[currency] && (cat === 'growth' || cat === 'laborInv') ? cmd : 0;
  return [acc, bon, fx, 0, c];
}

// Para el desempleo, un dato más alto es "malo" para la divisa.
export const higherIsGood = cat => cat !== 'laborInv' && cat !== 'oilInv';

// Fechas de anuncio de la Fed (fuente: federalreserve.gov, comunicado del 12-nov-2026).
// La reunión del 26-27 oct 2027 es solo de estrategia, sin decisión de tasa.
export const FED_DECISIONS = [
  '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17', '2028-01-26',
];

// BCE (comunicado del 30-jun-2026) y BoJ (calendario publicado el 31-jul-2026), día de la decisión.
export const ECB_DECISIONS = ['2027-02-04', '2027-03-18', '2027-04-29', '2027-06-10', '2027-07-22', '2027-09-09', '2027-10-28', '2027-12-16'];
export const BOJ_DECISIONS = ['2027-01-22', '2027-03-18', '2027-04-28', '2027-06-11', '2027-07-22', '2027-09-22', '2027-10-29', '2027-12-17'];
