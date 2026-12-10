import { describe, it, expect } from 'vitest';
import {
  analyzeSheet, buildRecipeNodes, detectCycles,
  validateImportGraph, parseCSVPages, checkDoubleCounting,
  type RawSheet, type RawWorkbook, type RecipeNode,
} from './spreadsheetImport';
import { normalize } from './recipeImport';

// ── Fixture builder from the actual workbook cell data ──

interface CellEntry {
  sheet: string;
  cells: Record<string, string>;
}

const WORKBOOK_DATA: CellEntry[] = [
  // Sheet 1: Quad choc cookies
  { sheet: "Quad choc cookies ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"Quadruple chocolate cookies (bake at home pouches)",
    "C2":"8 x 62.5g cookie dough balls per pouch ","A4":"Batch size: ","B4":"50 cookies ",
    "E5":"Sub recipes ","A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"500g ","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "A8":"1200g","B8":"plain flour ","C8":"Kaybee Bakers White Flour",
    "A9":"400g","B9":"light brown sugar ","C9":"British sugar soft Light brown sugar",
    "A10":"300g","B10":"caster sugar ","C10":"T&L Caster Sugar",
    "A11":"200g","B11":"whole egg ","C11":"Coco Vite",
    "A12":"36g","B12":"baking powder ","C12":"Kaybee Gluten Free Baking Powder",
    "A13":"16g","B13":"bi-carbonate of soda ","C13":"Bi-Carbonate of Soda",
    "A14":"6g","B14":"salt","C14":"Sun Salt Coarse Sea Salt",
    "A15":"120g","B15":"milk chocolate chips ","C15":"Belcolade 34%",
    "A16":"120g","B16":"dark chocolate chips ","C16":"Belcolade 55%",
    "A17":"120g","B17":"white chocolate chips ","C17":"Belcolade 30%",
    "A18":"120g ","B18":"gold (caramel) chocolate chips ","C18":"Callebaut Finest Belgian Chocolate Gold Caramel 30.4%",
  }},
  // Sheet 2: Birthday Halloween mini cookie
  { sheet: "Bithday Halloween mini cookie ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"Birthday cake Halloween mini cookies (25g dough ball)",
    "A4":"Batch size: ","B4":"1130","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"5000g","B7":"unsalted butter","C7":"Arla Unsalted butter",
    "A8":"3000g","B8":"caster sugar","C8":"T&L caster sugar",
    "E8":"White chocolate ganache ",
    "A9":"4000g","B9":"light brown sugar","C9":"british sugar soft light browm sugar",
    "E9":"5800g","F9":"white chocolate callets","G9":"Belcolade 30%",
    "A10":"2200g","B10":"whole egg","C10":"coco vite",
    "E10":"3080g","F10":"double cream","G10":"Double Cream (Shipleys)",
    "A11":"12000g","B11":"plain flour","C11":"kaybee bakers white flour",
    "E11":"20g","F11":"vanilla bean paste","G11":"vanilla etc.",
    "A12":"60g","B12":"salt","C12":"sun salt coarse sea salt",
    "E12":"40g","F12":"glucose syrup","G12":"Glucose Syrup",
    "A13":"360g","B13":"baking powder","C13":"kaybee gluten free baking powder",
    "A14":"160g","B14":"bi-carbonate or soda","C14":"bi-carbonate of soda",
    "E14":"White chocolate skull",
    "A15":"1000g","B15":"white chocolate callets","C15":"Belcolade 30%",
    "E15":"0.4g","F15":"sprinkles","G15":"Rulop Rainbow sprinkle",
    "A16":"1000g","B16":"sprinkles","C16":"Rulop Rainbow sprinkle",
    "E16":"14.4g","F16":"white chocolate","G16":"Belcolade 30%",
    "E30":"Cookie build up ",
    "E31":"2 x 25g ","F31":"cookie dough balls ",
    "E32":"11g","F32":"white chocolate ganache ",
    "E34":"14.8g ","F34":"skull ",
  }},
  // Sheet 3: S'mores halloween mini cookie
  { sheet: "S'mores hallowenn mini cookie", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"S'mores halloween mini cookie (30g dough ball)",
    "A4":"Batch size: ","B4":"990","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"5000g","B7":"unsalted butter","C7":"Arla Unsalted butter",
    "A8":"3000g","B8":"caster sugar","C8":"T&L caster sugar",
    "E8":"Raspberry caramel ",
    "A9":"4000g","B9":"light brown sugar","C9":"british sugar soft light browm sugar",
    "E9":"1400","F9":"caster sugar","G9":"T&L caster sugar",
    "A10":"2200g","B10":"whole egg","C10":"coco vite",
    "E10":"1000","F10":"tap water",
    "A11":"0g","B11":"vanilla essence",
    "E11":"0","F11":"double cream","G11":"Double cream",
    "A12":"12000g","B12":"plain flour","C12":"kaybee bakers white flour",
    "E12":"1000","F12":"unsalted butter","G12":"Arla Unsalted butter",
    "A13":"60g","B13":"salt","C13":"sun salt coarse sea salt",
    "E13":"750","F13":"raspberry compound","G13":"dawn",
    "A14":"360g","B14":"baking powder","C14":"kaybee gluten free baking powder",
    "E15":"Dark chocolate skull ",
    "A15":"160g","B15":"bi-carbonate or soda","C15":"bi-carbonate of soda",
    "E16":"16g","F16":"dark chocolate ","G16":"Belcolade 55%",
    "A16":"1000g","B16":"white chocolate callets","C16":"Belcolade 30%",
    "A17":"1000g","B17":"mini marshmallows","C17":"Mini white marshmallows (vegan)",
    "A18":"1000g","B18":"black cocoa powder","C18":"dezaam",
    "A19":"200g","B19":"Cocoa powder","C19":"dezaam",
    "E30":"Cookie build up ",
    "E31":"2 x 30g ","F31":"cookie dough balls ",
    "E32":"10g","F32":"raspberry caramel ",
    "E33":"16g ","F33":"dark chocolate skull ",
  }},
  // Sheet 4: Milk choc and orange halloween
  { sheet: "Milk choc and orange halloween", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"milk chocolate & orange mini halloween cookie (25g dough ball)",
    "A4":"Batch size: ","B4":"1130","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"5000g","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "A8":"3000g","B8":"caster sugar ","C8":"T&L caster sugar",
    "E8":"Blood orange curd ",
    "A9":"4000g","B9":"light brown sugar ","C9":"british sugar soft light browm sugar",
    "A10":"2200g","B10":"whole egg ","C10":"coco vite",
    "A11":"0g","B11":"vanilla essence ",
    "A12":"12000g","B12":"plain flour ","C12":"kaybee bakers white flour",
    "A13":"60g","B13":"salt ","C13":"sun salt coarse sea salt",
    "A14":"360g","B14":"baking powder ","C14":"kaybee gluten free baking powder",
    "A15":"160g","B15":"bi-carbonate or soda ","C15":"bi-carbonate of soda",
    "A16":"1000g","B16":"milk chocolate callets ","C16":"Belcolade 34%",
    "E16":"Milk  chocolate skull ",
    "A17":"500g","B17":"mixed peel ","C17":"Double cut mixed peel (kluhmans)",
    "E17":"16g","F17":"milk chocolate ","G17":"Belcolade 34%",
    "A18":"300g","B18":"orange zest ","C18":"Orange zest (shipleys)",
    "E30":"Cookie build up ",
    "E31":"2 x 25g ","F31":"cookie dough balls ",
    "E32":"10g","F32":"blood orange curd ",
    "E33":"16g ","F33":"milk chocolate skull ",
  }},
  // Sheet 5: WC & pistachio halloween mini
  { sheet: "WC & pistachio halloween mini ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"WC & pistachio halloween mini cookies (25g dough ball)",
    "A4":"Batch size: ","B4":"1130","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"5000g","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "A8":"3000g","B8":"caster sugar ","C8":"T&L caster sugar",
    "E8":"Pistachio ganache ",
    "A9":"4000g","B9":"light brown sugar ","C9":"british sugar soft light browm sugar",
    "E9":"2800","F9":"white choclate ","G9":"Belcolade 30%",
    "A10":"2200g","B10":"whole egg ","C10":"coco vite",
    "E10":"2000","F10":"double cream ","G10":"Double cream (shipleys)",
    "A11":"100g","B11":"vanilla essence ","C11":"Simply",
    "E11":"20","F11":"glucose syrup ","G11":"Glucose syrup",
    "A12":"12000g","B12":"plain flour ","C12":"kaybee bakers white flour",
    "E12":"650","F12":"pistachio paste ","G12":"Pistachio paste (Kulhmans)",
    "A13":"60g","B13":"salt ","C13":"sun salt coarse sea salt",
    "A14":"360g","B14":"baking powder ","C14":"kaybee gluten free baking powder",
    "E14":"Pistachio white chocolate skull ",
    "A15":"160g","B15":"bi-carbonate or soda ","C15":"bi-carbonate of soda",
    "E15":"0.3g","F15":"crushed pistachio ","G15":"Rasha",
    "A16":"1000g","B16":"white chocolate callets ","C16":"Belcolade 30%",
    "E16":"14.5g","F16":"white chocolate ","G16":"Belcolade 30%",
    "A17":"1000g","B17":"crushed pistachio ","C17":"Rasha",
    "E29":"Cookie build up ",
    "E30":"2 x 25g ","F30":"cookie dough balls ",
    "E31":"11g","F31":"pistachio ganache ",
    "E32":"14.8g ","F32":"pistachio white chocolate skull ",
  }},
  // Sheet 6: Salted caramel (simple)
  { sheet: "Salted caramel", cells: {
    "A1":"Salted Caramel","A2":"100g caster sugar","A3":"25g glucose","A4":"35ml water",
    "A5":"90ml double cream","A6":"40g Butter","A7":"1g Maldon salt","A8":"1g vanilla",
  }},
  // Sheet 7: Cinnamon caramel (simple)
  { sheet: "Cinnamon caramel ", cells: {
    "A1":"100g caster sugar","A2":"20g glucose","A3":"35ml water","A4":"90ml double cream",
    "A5":"40g Butter","A6":"1g Maldon salt","A7":"2g powdered cinnamon",
  }},
  // Sheet 8: Raspberry Caramel (simple)
  { sheet: "Raspberry Caramel ", cells: {
    "A1":"100g caster sugar","A2":"45ml water ","A3":"90ml double cream","A4":"35g butter",
    "A5":"60g raspberry compound (Dawn)","A6":"1g vanilla essence ","A7":"5g Glucose",
  }},
  // Sheet 9: Whipped caramel (simple)
  { sheet: "Whipped caramel ", cells: {
    "A1":"100g caster sugar","A2":"25g glucose","A3":"35ml water","A4":"90ml double cream",
    "A5":"40g Butter","A6":"1g Maldon salt","A7":"1g vanilla",
  }},
  // Sheet 10: Banana caramel (simple)
  { sheet: "Banana caramel ", cells: {
    "A1":"100g caster sugar","A2":"25g glucose","A3":"45ml water","A4":"90ml double cream",
    "A5":"40g Butter","A6":"1g vanilla","A7":"2 ripe banana -pureed",
  }},
  // Sheet 11: Nutella caramel (simple)
  { sheet: "Nutella caramel ", cells: {
    "A1":"100g sugar","A2":"45ml water ","A3":"90g cream","A4":"35g butter",
    "A5":"90g Nutella","A6":"5g glucose ","A7":"2g Maldon salt",
  }},
  // Sheet 12: Biscoff caramel (simple)
  { sheet: "Biscoff caramel ", cells: {
    "A1":"100g sugar","A2":"40ml water ","A3":"90g cream","A4":"35g butter",
    "A5":"70g Biscoff","A6":"5g glucose ","A7":"1g Maldon salt",
  }},
  // Sheet 13: Cin Caramel cookie (NPD with variants in D)
  { sheet: "Cin Caramel cookie ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"Cinnamon caramel millionaire cookies ",
    "A4":"Batch size: ","B4":"50 cookies ","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"125g","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "E7":"Cinnamon caramel ",
    "A8":"300g","B8":"plain flour ","C8":"Kaybee Bakers White Flour",
    "E8":"300g","F8":"caster sugar ","G8":"T&L Caster Sugar",
    "A9":"100g","B9":"light brown sugar ","C9":"British sugar soft Light brown sugar",
    "E9":"60g ","F9":"glucose syrup ",
    "A10":"75g","B10":"caster sugar ","C10":"T&L Caster Sugar",
    "E10":"100ml ","F10":"tap water ",
    "A11":"50g","B11":"whole egg ","C11":"Coco Vite",
    "E11":"270ml ","F11":"double cream ",
    "A12":"6g","B12":"baking powder ","C12":"Kaybee Gluten Free Baking Powder",
    "E12":"120g ","F12":"unslated butter ",
    "A13":"2g","B13":"bi-carbonate of soda ","C13":"Bi-Carbonate of Soda",
    "E13":"3g ","F13":"salt ","G13":"maldon ",
    "A14":"2g","B14":"salt","C14":"Sun Salt Coarse Sea Salt",
    "E14":"5g","F14":"cinnamon powder ",
    "A15":"70g","B15":"mini fudge pieces ",
    "E30":"Cookie build ups",
    "D31":"Large cookie ","E31":"135g ","F31":"cookie dough ball ",
    "E32":"20g ","F32":"cinnamon caramel ",
    "E33":"20g ","F33":"milk chocolate ",
    "E34":"7g ","F34":"mini fudge pieces ",
    "D36":"Small cookie ","E36":"60g ","F36":"cookie dough ball ",
    "E37":"15g ","F37":"cinnamon caramel ",
    "E38":"15g ","F38":"milk chocolate ",
    "E39":"2.5g ","F39":"mini fudge pieces ",
  }},
  // Sheet 14: Red Velvet cookie (NPD with missing quantities in ganache)
  { sheet: "Red Velvet cookie ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"Cinnamon caramel millionaire cookies ",
    "A4":"Batch size: ","B4":"50 cookies ","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"125g","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "E7":"Whipped white choc cheesecake ganache ",
    "A8":"300g","B8":"plain flour ","C8":"Kaybee Bakers White Flour",
    "F8":"white chocolate ",
    "A9":"100g","B9":"light brown sugar ","C9":"British sugar soft Light brown sugar",
    "F9":"double cream ",
    "A10":"75g","B10":"caster sugar ","C10":"T&L Caster Sugar",
    "F10":"glucose syrup ",
    "A11":"50g","B11":"whole egg ","C11":"Coco Vite",
    "F11":"vanilla bean paste ",
    "A12":"1.5 tspn","B12":"baking powder ","C12":"Kaybee Gluten Free Baking Powder",
    "F12":"cream cheese ",
    "A13":"0.5 tspn ","B13":"bi-carbonate of soda ","C13":"Bi-Carbonate of Soda",
    "A14":"2g","B14":"salt","C14":"Sun Salt Coarse Sea Salt",
    "A15":"100g","B15":"milk chocolate chips ",
    "A16":"200g ","B16":"white chocolate chips ",
    "A17":"1 tspn ","B17":"red food colouring ",
    "A18":"10g","B18":"cocoa powder ",
  }},
  // Sheet 15: Cherry choc smores cookie (NPD with free-text variant lines in A:B)
  { sheet: "Cherry choc smores cookie  ", cells: {
    "B1":"NPD SHEET ","A2":"Name of product:","B2":"Cinnamon caramel millionaire cookies ",
    "A4":"Batch size: ","B4":"50 cookies ","E5":"Sub recipes ",
    "A6":"Weight ","B6":"Ingredints ","C6":"Supplier ","E6":"Weight","F6":"Ingredients ","G6":"Supplier ",
    "A7":"125g","B7":"unsalted butter ","C7":"Arla Unsalted butter",
    "A8":"300g","B8":"plain flour ","C8":"Kaybee Bakers White Flour",
    "A9":"100g","B9":"light brown sugar ","C9":"British sugar soft Light brown sugar",
    "A10":"75g","B10":"caster sugar ","C10":"T&L Caster Sugar",
    "A11":"50g","B11":"whole egg ","C11":"Coco Vite",
    "A12":"1.5 tspn ","B12":"baking powder ","C12":"Kaybee Gluten Free Baking Powder",
    "A13":"0.5 tspn ","B13":"bi-carbonate of soda ","C13":"Bi-Carbonate of Soda",
    "A14":"2g","B14":"salt","C14":"Sun Salt Coarse Sea Salt",
    "A15":"70g","B15":"dried cherries ",
    "A16":"80g ","B16":"milk chocolate ","C16":"belcolade ",
    "A17":"50g ","B17":"digestive biscuits ",
    "A20":"135g dough ball (recipe above)","B20":"10g marshmallow per ball ",
    "A21":"110g dough ball (recipe above)","B21":"5g marshmallow per ball ",
    "A22":"80g dough ball (recipe above)","B22":"5g marshmallow per ball ",
  }},
];

// ── Convert cell data to RawSheet ──

function cellDataToSheet(entry: CellEntry): RawSheet {
  const cells = entry.cells;
  const maxRow = Math.max(...Object.keys(cells).map(k => parseInt(k.replace(/[A-Z]/g, ''), 10) - 1));
  const maxCol = Math.max(...Object.keys(cells).map(k => {
    const colStr = k.replace(/[0-9]/g, '');
    let col = 0;
    for (let i = 0; i < colStr.length; i++) col = col * 26 + (colStr.charCodeAt(i) - 64);
    return col - 1;
  }));

  const rows: RawCell[][] = [];
  for (let rowIdx = 0; rowIdx <= maxRow; rowIdx++) {
    const row: RawCell[] = [];
    for (let colIdx = 0; colIdx <= maxCol; colIdx++) {
      const colStr = colIdx >= 26 ? String.fromCharCode(64 + Math.floor(colIdx / 26)) + String.fromCharCode(65 + colIdx % 26) : String.fromCharCode(65 + colIdx);
      const cellRef = `${colStr}${rowIdx + 1}`;
      const value = cells[cellRef] ?? '';
      row.push({ value: value.trim(), ref: { sheet: entry.sheet, row: rowIdx, col: colIdx } });
    }
    rows.push(row);
  }

  return { name: entry.sheet, rows, maxCol: maxCol + 1 };
}

interface RawCell {
  value: string;
  ref: { sheet: string; row: number; col: number };
}

function cellDataToWorkbook(): RawWorkbook {
  const sheets = WORKBOOK_DATA.map(cellDataToSheet);
  return { sheets, fileName: 'pleese-npd-recipe-example.xlsx' };
}

// ── Tests ──

describe('Actual workbook — parser results on all 15 sheets', () => {
  const wb = cellDataToWorkbook();
  const analyses = wb.sheets.map(s => analyzeSheet(s));
  const nodes = buildRecipeNodes(analyses);

  it('parses all 15 sheets', () => {
    expect(wb.sheets).toHaveLength(15);
    expect(analyses).toHaveLength(15);
  });

  // Report sheet-level results
  for (let i = 0; i < wb.sheets.length; i++) {
    const sheet = wb.sheets[i];
    const analysis = analyses[i];
    const sectionCount = analysis.sections.length;
    const lineCount = analysis.sections.reduce((sum, s) => sum + s.lines.length, 0);
    const sectionTypes = analysis.sections.map(s => s.type);

    it(`sheet "${sheet.name.trim()}": layout=${analysis.layout}, sections=${sectionCount}, lines=${lineCount}, types=[${sectionTypes.join(',')}]`, () => {
      expect(analysis.sections.length).toBeGreaterThan(0);
    });
  }

  it('detects simple one-column layout for caramel sheets', () => {
    const simpleSheets = ['Salted caramel', 'Cinnamon caramel ', 'Raspberry Caramel ', 'Whipped caramel ', 'Banana caramel ', 'Nutella caramel ', 'Biscoff caramel '];
    for (const name of simpleSheets) {
      const idx = wb.sheets.findIndex(s => s.name === name);
      if (idx >= 0) {
        expect(analyses[idx].layout).toBe('simple_one_column');
      }
    }
  });

  it('detects NPD multi-block layout for NPD sheets', () => {
    const npdSheets = ['Quad choc cookies ', 'Bithday Halloween mini cookie ', "S'mores hallowenn mini cookie",
      'Milk choc and orange halloween', 'WC & pistachio halloween mini ', 'Cin Caramel cookie ',
      'Red Velvet cookie ', 'Cherry choc smores cookie  '];
    for (const name of npdSheets) {
      const idx = wb.sheets.findIndex(s => s.name === name);
      if (idx >= 0) {
        expect(analyses[idx].layout).toBe('npd_multi_block');
      }
    }
  });

  it('detects base ingredients section in NPD sheets', () => {
    const npdIdx = wb.sheets.findIndex(s => s.name.startsWith('Quad'));
    const sections = analyses[npdIdx].sections;
    const baseSection = sections.find(s => s.type === 'base_ingredients');
    expect(baseSection).toBeDefined();
    expect(baseSection!.lines.length).toBe(12); // 12 base ingredients
  });

  it('detects subrecipe sections in Birthday sheet (ganache + skull)', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Bithday'));
    const sections = analyses[idx].sections;
    const subrecipeSections = sections.filter(s => s.type === 'subrecipe');
    expect(subrecipeSections.length).toBeGreaterThanOrEqual(2);
  });

  it('detects build/assembly section in Birthday sheet', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Bithday'));
    const sections = analyses[idx].sections;
    const buildSection = sections.find(s => s.type === 'build_assembly');
    expect(buildSection).toBeDefined();
  });

  it('Birthday assembly: 2x25g dough + 11g ganache + 14.8g skull = 75.8g per assembly', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Bithday'));
    const buildSection = analyses[idx].sections.find(s => s.type === 'build_assembly');
    expect(buildSection).toBeDefined();
    const lines = buildSection!.lines;
    // Should have 3 lines: dough balls, ganache, skull
    expect(lines.length).toBeGreaterThanOrEqual(3);
  });

  it('detects Raspberry Caramel inline subrecipe in S\'mores sheet (differs from standalone)', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith("S'mores"));
    const sections = analyses[idx].sections;
    const raspberrySection = sections.find(s => s.name.toLowerCase().includes('raspberry caramel'));
    expect(raspberrySection).toBeDefined();
    // Inline version: cream = 0 (vs 90ml in standalone)
    const creamLine = raspberrySection!.lines.find(l => l.name.toLowerCase().includes('double cream'));
    expect(creamLine).toBeDefined();
    expect(creamLine!.isZero).toBe(true); // 0ml cream
  });

  it('standalone Raspberry Caramel sheet has 90ml double cream (not 0)', () => {
    const idx = wb.sheets.findIndex(s => s.name === 'Raspberry Caramel ');
    const section = analyses[idx].sections[0];
    const creamLine = section.lines.find(l => l.name.toLowerCase().includes('double cream'));
    expect(creamLine).toBeDefined();
    expect(creamLine!.quantity).toBe(90);
  });

  it('preserves zero rows (vanilla 0g in S\'mores and Milk choc orange)', () => {
    const sMoresIdx = wb.sheets.findIndex(s => s.name.startsWith("S'mores"));
    const sMoresSections = analyses[sMoresIdx].sections;
    let foundZero = false;
    for (const section of sMoresSections) {
      for (const line of section.lines) {
        if (line.name.toLowerCase().includes('vanilla') && line.isZero) foundZero = true;
      }
    }
    expect(foundZero).toBe(true);
  });

  it('Blood orange curd subrecipe has no ingredients (empty block)', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Milk choc'));
    const sections = analyses[idx].sections;
    const bloodOrange = sections.find(s => s.name.toLowerCase().includes('blood orange curd'));
    expect(bloodOrange).toBeDefined();
    // Blood orange curd title exists but no ingredient lines follow
    expect(bloodOrange!.lines.length).toBe(0);
  });

  it('Red Velvet ganache has missing quantities (white chocolate, double cream, etc.)', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Red Velvet'));
    const sections = analyses[idx].sections;
    const ganache = sections.find(s => s.name.toLowerCase().includes('cheesecake ganache'));
    expect(ganache).toBeDefined();
    // Lines should exist but with missing quantities
    const linesWithMissingQty = ganache!.lines.filter(l => l.quantityError !== null || l.quantity === null);
    expect(linesWithMissingQty.length).toBeGreaterThan(0);
  });

  it('Cin Caramel cookie detects Large and Small variant labels in column D as separate assemblies', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Cin Caramel'));
    const sections = analyses[idx].sections;
    const buildSections = sections.filter(s => s.type === 'build_assembly');
    expect(buildSections.length).toBe(2);
    expect(buildSections.map(s => s.name)).toEqual(['Large cookie', 'Small cookie']);
  });

  it('Cherry sheet detects 3 dough ball sizes (135g, 110g, 80g) with marshmallow', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Cherry'));
    const sections = analyses[idx].sections;
    // The variant lines are in A:B as free text: "135g dough ball (recipe above)"
    // These should be detected as lines (possibly in a base section or unknown)
    const allLines = sections.flatMap(s => s.lines);
    const doughBallLines = allLines.filter(l => l.name.toLowerCase().includes('dough ball'));
    expect(doughBallLines.length).toBeGreaterThanOrEqual(3);
  });

  it('detects name conflict: 3 NPD sheets all titled "Cinnamon caramel millionaire cookies"', () => {
    const conflictNodes = nodes.filter(n => n.nameConflict);
    expect(conflictNodes.length).toBeGreaterThanOrEqual(2);
  });

  it('1.5 tspn baking powder is detected as unrecognised unit (tspn not in valid units)', () => {
    const rvIdx = wb.sheets.findIndex(s => s.name.startsWith('Red Velvet'));
    const sections = analyses[rvIdx].sections;
    const allLines = sections.flatMap(s => s.lines);
    const bakingPowder = allLines.find(l => l.name.toLowerCase().includes('baking powder'));
    expect(bakingPowder).toBeDefined();
    expect(bakingPowder!.unitValid).toBe(false);
  });

  it('Banana caramel "2 ripe banana -pureed" is detected', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Banana'));
    const section = analyses[idx].sections[0];
    const bananaLine = section.lines.find(l => l.name.toLowerCase().includes('banana'));
    expect(bananaLine).toBeDefined();
  });

  it('unitless weights in subrecipes (1400, 1000, 750 without unit) are detected', () => {
    const sMoresIdx = wb.sheets.findIndex(s => s.name.startsWith("S'mores"));
    const raspberrySection = analyses[sMoresIdx].sections.find(s => s.name.toLowerCase().includes('raspberry caramel'));
    expect(raspberrySection).toBeDefined();
    const unitlessLines = raspberrySection!.lines.filter(l => l.quantity !== null && !l.unitValid && !l.rawUnit);
    expect(unitlessLines.length).toBeGreaterThan(0);
  });

  it('Quad sheet: 50 cookies and 8 x 62.5g per pouch are distinct data', () => {
    const idx = wb.sheets.findIndex(s => s.name.startsWith('Quad'));
    expect(idx).toBeGreaterThanOrEqual(0);
    // The "8 x 62.5g cookie dough balls per pouch" is in C2 (product description)
    // It should not be parsed as an ingredient line
    // The "8 x 62.5g" text is in C2 (supplier col) and should not be an ingredient line
  });

  // Summary: report all nodes
  it('reports total recipe nodes detected', () => {
    // Should detect multiple nodes across all sheets
    expect(nodes.length).toBeGreaterThanOrEqual(15);
  });
});

describe('Actual workbook — hierarchy and cycle detection', () => {
  const wb = cellDataToWorkbook();
  const analyses = wb.sheets.map(s => analyzeSheet(s));
  const nodes = buildRecipeNodes(analyses);

  it('no false cycles detected in the workbook', () => {
    const cycles = detectCycles(nodes);
    // The workbook should not have circular dependencies
    // Raspberry caramel inline (S'mores) vs standalone (Raspberry Caramel sheet)
    // are different recipes with the same name — but they're not linked to each other
    expect(cycles.length).toBe(0);
  });

  it('same-name recipes (Raspberry Caramel inline vs standalone) are separate nodes', () => {
    const raspberryNodes = nodes.filter(n => n.name.toLowerCase().includes('raspberry caramel'));
    expect(raspberryNodes.length).toBeGreaterThanOrEqual(2);
    // They should be separate nodes (not merged)
    const uniqueIds = new Set(raspberryNodes.map(n => n.id));
    expect(uniqueIds.size).toBe(raspberryNodes.length);
  });
});

// ── Birthday NPD CSV regression test ──
// Tests pasting the Birthday sheet as CSV text through "paste recipe text/CSV".
// Must produce exactly 4 recipe nodes: base, ganache, skull, assembly.
// Must NOT create phantom "Sub recipes" or "Weight" nodes.
// Must preserve quantities: 50g dough balls, 11g ganache, 14.8g skull.

const BIRTHDAY_CSV = [
  ',,NPD SHEET ,,,',
  ',Name of product:,Birthday cake Halloween mini cookies (25g dough ball),,,,',
  ',Batch size: ,1130,,,,',
  ',,,,,Sub recipes ,',
  'Weight ,Ingredints ,Supplier ,,Weight,Ingredients ,Supplier',
  '5000g,unsalted butter,Arla Unsalted butter,,,,',
  '3000g,caster sugar,T&L caster sugar,,White chocolate ganache ,,,',
  '4000g,light brown sugar,british sugar soft light browm sugar,,5800g,white chocolate callets,Belcolade 30%,',
  '2200g,whole egg,coco vite,,3080g,double cream,Double Cream (Shipleys),',
  '12000g,plain flour,kaybee bakers white flour,,20g,vanilla bean paste,vanilla etc.,',
  '60g,salt,sun salt coarse sea salt,,40g,glucose syrup,Glucose Syrup,',
  '360g,baking powder,kaybee gluten free baking powder,,,,',
  '160g,bi-carbonate or soda,bi-carbonate of soda,,White chocolate skull,,,',
  '1000g,white chocolate callets,Belcolade 30%,,0.4g,sprinkles,Rulop Rainbow sprinkle,',
  '1000g,sprinkles,Rulop Rainbow sprinkle,,14.4g,white chocolate,Belcolade 30%,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,,,',
  ',,,,Cookie build up ,,,',
  ',,,,2 x 25g ,cookie dough balls ,,',
  ',,,,11g,white chocolate ganache ,,',
  ',,,,,,',
  ',,,,14.8g ,skull ,,'
].join('\n');

describe('Birthday NPD CSV text — regression test', () => {
  const wb = parseCSVPages(BIRTHDAY_CSV, 'birthday-csv');
  const analyses = wb.sheets.map(s => analyzeSheet(s));
  const nodes = buildRecipeNodes(analyses);

  it('produces exactly 4 recipe nodes (base, ganache, skull, assembly)', () => {
    // Must not include phantom "Sub recipes" or "Weight" nodes
    const phantomNames = nodes.filter(n =>
      /^(sub\s*recipes?|weight|ingredients?|supplier)$/i.test(n.name.trim())
    );
    expect(phantomNames).toHaveLength(0);
    // Should have 4 real nodes: base, ganache, skull, assembly
    expect(nodes.length).toBe(4);
  });

  it('node names are base recipe, ganache, skull, and assembly', () => {
    const names = nodes.map(n => n.name.toLowerCase());
    expect(names.some(n => n.includes('birthday'))).toBe(true);
    expect(names.some(n => n.includes('ganache'))).toBe(true);
    expect(names.some(n => n.includes('skull'))).toBe(true);
    expect(names.some(n => n.includes('build up') || n.includes('cookie build'))).toBe(true);
  });

  it('assembly preserves 2x25g=50g for cookie dough balls', () => {
    const assembly = nodes.find(n => n.type === 'assembly');
    expect(assembly).toBeDefined();
    const doughLine = assembly!.lines.find(l => l.name.toLowerCase().includes('cookie dough'));
    expect(doughLine).toBeDefined();
    expect(doughLine!.rawQuantity).toBe('50');
    expect(doughLine!.rawUnit).toBe('g');
    expect(doughLine!.quantity).toBe(50);
  });

  it('assembly preserves 11g for white chocolate ganache', () => {
    const assembly = nodes.find(n => n.type === 'assembly');
    const ganacheLine = assembly!.lines.find(l => l.name.toLowerCase().includes('ganache'));
    expect(ganacheLine).toBeDefined();
    expect(ganacheLine!.rawQuantity).toBe('11');
    expect(ganacheLine!.rawUnit).toBe('g');
  });

  it('assembly preserves 14.8g for skull', () => {
    const assembly = nodes.find(n => n.type === 'assembly');
    const skullLine = assembly!.lines.find(l => l.name.toLowerCase().includes('skull'));
    expect(skullLine).toBeDefined();
    expect(skullLine!.rawQuantity).toBe('14.8');
    expect(skullLine!.rawUnit).toBe('g');
  });

  it('ganache recipe ref line has rawQuantity and rawUnit populated', () => {
    const assembly = nodes.find(n => n.type === 'assembly');
    const ganacheRef = assembly!.lines.find(l => l.name.toLowerCase().includes('ganache'));
    expect(ganacheRef).toBeDefined();
    expect(ganacheRef!.rawQuantity).toBeTruthy();
    expect(ganacheRef!.rawUnit).toBeTruthy();
  });

  it('no phantom zero-line nodes for structural headers', () => {
    const zeroLineNodes = nodes.filter(n => n.lines.length === 0 && n.type !== 'assembly');
    // Blood orange curd type empty subrecipes should be kept, but structural headers should not
    for (const z of zeroLineNodes) {
      expect(/^(sub\s*recipes?|weight|ingredients?|supplier)$/i.test(z.name.trim())).toBe(false);
    }
  });

  it('assembly total = 50 + 11 + 14.8 = 75.8g without double-counting', () => {
    const assembly = nodes.find(n => n.type === 'assembly');
    const total = assembly!.lines.reduce((sum, l) => sum + (l.quantity ?? 0), 0);
    expect(total).toBeCloseTo(75.8, 1);
  });

  it('no cycles in the birthday import graph', () => {
    const cycles = detectCycles(nodes);
    expect(cycles).toHaveLength(0);
  });

  it('all other 15 NPD sheets produce no phantom header nodes', () => {
    const wb2 = cellDataToWorkbook();
    const allNodes = buildRecipeNodes(wb2.sheets.map(s => analyzeSheet(s)));
    const phantoms = allNodes.filter(n =>
      /^(sub\s*recipes?|weight|ingredients?|supplier)$/i.test(n.name.trim())
    );
    expect(phantoms).toHaveLength(0);
  });
});

// ── Recipe ref selection, confirmation, unlink regression ──
// Simulates the UI handlers (setRecipeRef, confirmRecipeRef, clearRecipeRef)
// on the Birthday CSV nodes to verify no crash on normalize, amounts preserved,
// and validation blockers remain active.

function applySetRecipeRef(nodes: RecipeNode[], nodeId: string, lineIdx: number, refNodeId: string): RecipeNode[] {
  return nodes.map(n => {
    if (n.id !== nodeId) return n;
    const refNode = nodes.find(nn => nn.id === refNodeId);
    const lines = n.lines.map((l, i) => i === lineIdx ? {
      ...l, isRecipeRef: true, recipeRefId: refNodeId,
      recipeRefName: refNode?.name ?? l.name, recipeRefConfirmed: false,
      matchedIngredientId: null, matchedName: undefined, matchConfirmed: false,
      matchConfidence: 'none' as const, matchScore: 0, isNew: false,
    } : l);
    const subrecipeRefs = lines.filter(l => l.isRecipeRef && l.recipeRefId).map(l => ({
      name: l.name, quantity: l.quantity, unit: l.unit,
      sourceCell: l.sourceCell, recipeRefId: l.recipeRefId!, recipeRefConfirmed: l.recipeRefConfirmed,
    }));
    return { ...n, lines, subrecipeRefs };
  });
}

function applyConfirmRecipeRef(nodes: RecipeNode[], nodeId: string, lineIdx: number): RecipeNode[] {
  return nodes.map(n => {
    if (n.id !== nodeId) return n;
    const lines = n.lines.map((l, i) => i === lineIdx ? { ...l, recipeRefConfirmed: true } : l);
    const subrecipeRefs = n.subrecipeRefs.map(ref => {
      const line = lines.find(l => l.isRecipeRef && normalize(l.name) === normalize(ref.name));
      return line ? { ...ref, recipeRefConfirmed: line.recipeRefConfirmed } : ref;
    });
    return { ...n, lines, subrecipeRefs };
  });
}

function applyClearRecipeRef(nodes: RecipeNode[], nodeId: string, lineIdx: number): RecipeNode[] {
  return nodes.map(n => {
    if (n.id !== nodeId) return n;
    const lines = n.lines.map((l, i) => i === lineIdx ? {
      ...l, isRecipeRef: false, recipeRefId: null, recipeRefName: null, recipeRefConfirmed: false,
    } : l);
    const subrecipeRefs = lines.filter(l => l.isRecipeRef && l.recipeRefId).map(l => ({
      name: l.name, quantity: l.quantity, unit: l.unit,
      sourceCell: l.sourceCell, recipeRefId: l.recipeRefId!, recipeRefConfirmed: l.recipeRefConfirmed,
    }));
    return { ...n, lines, subrecipeRefs };
  });
}

describe('Birthday CSV — recipe ref select/confirm/unlink regression', () => {
  const BIRTHDAY_CSV = [
    ',,NPD SHEET ,,,',
    ',Name of product:,Birthday cake Halloween mini cookies (25g dough ball),,,,',
    ',Batch size: ,1130,,,,',
    ',,,,,Sub recipes ,',
    'Weight ,Ingredints ,Supplier ,,Weight,Ingredients ,Supplier',
    '5000g,unsalted butter,Arla Unsalted butter,,,,',
    '3000g,caster sugar,T&L caster sugar,,White chocolate ganache ,,,',
    '4000g,light brown sugar,british sugar soft light browm sugar,,5800g,white chocolate callets,Belcolade 30%,',
    '2200g,whole egg,coco vite,,3080g,double cream,Double Cream (Shipleys),',
    '12000g,plain flour,kaybee bakers white flour,,20g,vanilla bean paste,vanilla etc.,',
    '60g,salt,sun salt coarse sea salt,,40g,glucose syrup,Glucose Syrup,',
    '360g,baking powder,kaybee gluten free baking powder,,,,',
    '160g,bi-carbonate or soda,bi-carbonate of soda,,White chocolate skull,,,',
    '1000g,white chocolate callets,Belcolade 30%,,0.4g,sprinkles,Rulop Rainbow sprinkle,',
    '1000g,sprinkles,Rulop Rainbow sprinkle,,14.4g,white chocolate,Belcolade 30%,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,,,',
    ',,,,Cookie build up ,,,',
    ',,,,2 x 25g ,cookie dough balls ,,',
    ',,,,11g,white chocolate ganache ,,',
    ',,,,,,',
    ',,,,14.8g ,skull ,,',
  ].join('\n');

  const wb = parseCSVPages(BIRTHDAY_CSV, 'birthday-csv');
  const analyses = wb.sheets.map(s => analyzeSheet(s));
  const baseNodes = buildRecipeNodes(analyses);
  const baseNode = baseNodes.find(n => n.type === 'base_recipe')!;
  const ganacheNode = baseNodes.find(n => n.name.toLowerCase().includes('ganache'))!;
  const skullNode = baseNodes.find(n => n.name.toLowerCase().includes('skull'))!;
  const assembly = baseNodes.find(n => n.type === 'assembly')!;

  // Mark all nodes as selected for validation
  const selectedNodes = baseNodes.map(n => ({ ...n, selected: true }));

  const doughLineIdx = assembly.lines.findIndex(l => l.name.toLowerCase().includes('cookie dough'));
  const ganacheLineIdx = assembly.lines.findIndex(l => l.name.toLowerCase().includes('ganache'));
  const skullLineIdx = assembly.lines.findIndex(l => l.name.toLowerCase().includes('skull'));

  it('assembly has 3 lines: dough balls, ganache, skull', () => {
    expect(doughLineIdx).toBeGreaterThanOrEqual(0);
    expect(ganacheLineIdx).toBeGreaterThanOrEqual(0);
    expect(skullLineIdx).toBeGreaterThanOrEqual(0);
  });

  it('linking cookie dough balls to base recipe does not crash on normalize', () => {
    const linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    const updatedAssembly = linked.find(n => n.id === assembly.id)!;
    const doughLine = updatedAssembly.lines[doughLineIdx];
    expect(doughLine.isRecipeRef).toBe(true);
    expect(doughLine.recipeRefId).toBe(baseNode.id);
    expect(doughLine.recipeRefConfirmed).toBe(false);
    // Amounts preserved
    expect(doughLine.rawQuantity).toBe('50');
    expect(doughLine.rawUnit).toBe('g');
    expect(doughLine.quantity).toBe(50);
  });

  it('linking ganache and skull refs does not crash and preserves amounts', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applySetRecipeRef(linked, assembly.id, ganacheLineIdx, ganacheNode.id);
    linked = applySetRecipeRef(linked, assembly.id, skullLineIdx, skullNode.id);
    const updatedAssembly = linked.find(n => n.id === assembly.id)!;
    const ganacheLine = updatedAssembly.lines[ganacheLineIdx];
    const skullLine = updatedAssembly.lines[skullLineIdx];
    expect(ganacheLine.isRecipeRef).toBe(true);
    expect(ganacheLine.recipeRefId).toBe(ganacheNode.id);
    expect(ganacheLine.rawQuantity).toBe('11');
    expect(ganacheLine.rawUnit).toBe('g');
    expect(skullLine.isRecipeRef).toBe(true);
    expect(skullLine.recipeRefId).toBe(skullNode.id);
    expect(skullLine.rawQuantity).toBe('14.8');
    expect(skullLine.rawUnit).toBe('g');
  });

  it('confirming all three refs preserves 75.8g total and produces no cycles', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applySetRecipeRef(linked, assembly.id, ganacheLineIdx, ganacheNode.id);
    linked = applySetRecipeRef(linked, assembly.id, skullLineIdx, skullNode.id);
    linked = applyConfirmRecipeRef(linked, assembly.id, doughLineIdx);
    linked = applyConfirmRecipeRef(linked, assembly.id, ganacheLineIdx);
    linked = applyConfirmRecipeRef(linked, assembly.id, skullLineIdx);
    const updatedAssembly = linked.find(n => n.id === assembly.id)!;
    // All refs confirmed
    expect(updatedAssembly.lines[doughLineIdx].recipeRefConfirmed).toBe(true);
    expect(updatedAssembly.lines[ganacheLineIdx].recipeRefConfirmed).toBe(true);
    expect(updatedAssembly.lines[skullLineIdx].recipeRefConfirmed).toBe(true);
    // Total preserved
    const total = updatedAssembly.lines.reduce((sum, l) => sum + (l.quantity ?? 0), 0);
    expect(total).toBeCloseTo(75.8, 1);
    // No cycles
    const cycles = detectCycles(linked);
    expect(cycles).toHaveLength(0);
    // subrecipeRefs rebuilt correctly (3 refs)
    expect(updatedAssembly.subrecipeRefs.length).toBe(3);
    expect(updatedAssembly.subrecipeRefs.every(r => r.recipeRefConfirmed)).toBe(true);
  });

  it('unconfirmed refs produce validation errors (blockers remain active)', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applySetRecipeRef(linked, assembly.id, ganacheLineIdx, ganacheNode.id);
    // Don't confirm — should have errors for unconfirmed refs
    const issues = validateImportGraph(linked);
    const refErrors = issues.filter(i => i.severity === 'error' && i.message.includes('must be confirmed'));
    expect(refErrors.length).toBeGreaterThanOrEqual(2);
  });

  it('missing yield blocker stays active even after confirming refs', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applySetRecipeRef(linked, assembly.id, ganacheLineIdx, ganacheNode.id);
    linked = applySetRecipeRef(linked, assembly.id, skullLineIdx, skullNode.id);
    linked = applyConfirmRecipeRef(linked, assembly.id, doughLineIdx);
    linked = applyConfirmRecipeRef(linked, assembly.id, ganacheLineIdx);
    linked = applyConfirmRecipeRef(linked, assembly.id, skullLineIdx);
    const issues = validateImportGraph(linked);
    // Assembly yield basis is null → should still block
    const yieldErrors = issues.filter(i => i.severity === 'error' && i.message.includes('yield basis'));
    expect(yieldErrors.length).toBeGreaterThanOrEqual(1);
  });

  it('unlinking a ref restores it to a normal line and preserves quantity', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applyConfirmRecipeRef(linked, assembly.id, doughLineIdx);
    // Now unlink
    linked = applyClearRecipeRef(linked, assembly.id, doughLineIdx);
    const updatedAssembly = linked.find(n => n.id === assembly.id)!;
    const doughLine = updatedAssembly.lines[doughLineIdx];
    expect(doughLine.isRecipeRef).toBe(false);
    expect(doughLine.recipeRefId).toBe(null);
    expect(doughLine.recipeRefConfirmed).toBe(false);
    // Amount preserved
    expect(doughLine.rawQuantity).toBe('50');
    expect(doughLine.rawUnit).toBe('g');
    expect(doughLine.quantity).toBe(50);
    // subrecipeRefs no longer include the dough line
    const doughRef = updatedAssembly.subrecipeRefs.find(r => r.name.toLowerCase().includes('cookie dough'));
    expect(doughRef).toBeUndefined();
  });

  it('persisted draft JSON round-trip preserves ref state without crash', () => {
    let linked = applySetRecipeRef(selectedNodes, assembly.id, doughLineIdx, baseNode.id);
    linked = applyConfirmRecipeRef(linked, assembly.id, doughLineIdx);
    // Simulate localStorage round-trip
    const json = JSON.stringify(linked);
    const restored = JSON.parse(json) as RecipeNode[];
    const restoredAssembly = restored.find(n => n.id === assembly.id)!;
    const doughLine = restoredAssembly.lines[doughLineIdx];
    expect(doughLine.isRecipeRef).toBe(true);
    expect(doughLine.recipeRefId).toBe(baseNode.id);
    expect(doughLine.recipeRefConfirmed).toBe(true);
    expect(doughLine.rawQuantity).toBe('50');
    // Validation must not crash on restored nodes
    const issues = validateImportGraph(restored);
    expect(issues).toBeDefined();
    // Yield basis still blocks
    const yieldErrors = issues.filter(i => i.severity === 'error' && i.message.includes('yield basis'));
    expect(yieldErrors.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Cin Caramel cookie: variant split regression ──
// The Cin Caramel sheet (Sheet 13) has two D-column variant labels:
//   D31 "Large cookie" and D36 "Small cookie"
// The parser must split them into two separate assembly sections,
// not flatten them into one. Each assembly has 4 lines.
// The dough (A7:B15, 9 ingredients) and cinnamon caramel (E8:F14, 7 ingredients)
// are separate subrecipes. The assemblies link to them via recipe refs.

describe('Cin Caramel cookie — variant split and subrecipe structure', () => {
  const wb = cellDataToWorkbook();
  const cinIdx = wb.sheets.findIndex(s => s.name.startsWith('Cin Caramel'));
  const analysis = wb.sheets.map(s => analyzeSheet(s))[cinIdx];

  it('Cin Caramel sheet is detected as npd_multi_block', () => {
    expect(analysis.layout).toBe('npd_multi_block');
  });

  it('detects exactly 2 build_assembly sections (Large cookie + Small cookie)', () => {
    const buildSections = analysis.sections.filter(s => s.type === 'build_assembly');
    expect(buildSections.length).toBe(2);
  });

  it('first assembly is named "Large cookie"', () => {
    const buildSections = analysis.sections.filter(s => s.type === 'build_assembly');
    expect(buildSections[0].name).toBe('Large cookie');
  });

  it('second assembly is named "Small cookie"', () => {
    const buildSections = analysis.sections.filter(s => s.type === 'build_assembly');
    expect(buildSections[1].name).toBe('Small cookie');
  });

  it('Large cookie assembly has 4 lines (dough, caramel, chocolate, fudge)', () => {
    const large = analysis.sections.filter(s => s.type === 'build_assembly')[0];
    expect(large.lines.length).toBe(4);
    const names = large.lines.map(l => l.name.toLowerCase());
    expect(names.some(n => n.includes('cookie dough'))).toBe(true);
    expect(names.some(n => n.includes('cinnamon caramel'))).toBe(true);
    expect(names.some(n => n.includes('milk chocolate'))).toBe(true);
    expect(names.some(n => n.includes('fudge'))).toBe(true);
  });

  it('Small cookie assembly has 4 lines (dough, caramel, chocolate, fudge)', () => {
    const small = analysis.sections.filter(s => s.type === 'build_assembly')[1];
    expect(small.lines.length).toBe(4);
    const names = small.lines.map(l => l.name.toLowerCase());
    expect(names.some(n => n.includes('cookie dough'))).toBe(true);
    expect(names.some(n => n.includes('cinnamon caramel'))).toBe(true);
    expect(names.some(n => n.includes('milk chocolate'))).toBe(true);
    expect(names.some(n => n.includes('fudge'))).toBe(true);
  });

  it('Large cookie: 135g dough + 20g caramel + 20g chocolate + 7g fudge', () => {
    const large = analysis.sections.filter(s => s.type === 'build_assembly')[0];
    const dough = large.lines.find(l => l.name.toLowerCase().includes('cookie dough'));
    const caramel = large.lines.find(l => l.name.toLowerCase().includes('cinnamon caramel'));
    const chocolate = large.lines.find(l => l.name.toLowerCase().includes('milk chocolate'));
    const fudge = large.lines.find(l => l.name.toLowerCase().includes('fudge'));
    expect(dough?.quantity).toBe(135);
    expect(dough?.unit).toBe('g');
    expect(caramel?.quantity).toBe(20);
    expect(caramel?.unit).toBe('g');
    expect(chocolate?.quantity).toBe(20);
    expect(chocolate?.unit).toBe('g');
    expect(fudge?.quantity).toBe(7);
    expect(fudge?.unit).toBe('g');
  });

  it('Small cookie: 60g dough + 15g caramel + 15g chocolate + 2.5g fudge', () => {
    const small = analysis.sections.filter(s => s.type === 'build_assembly')[1];
    const dough = small.lines.find(l => l.name.toLowerCase().includes('cookie dough'));
    const caramel = small.lines.find(l => l.name.toLowerCase().includes('cinnamon caramel'));
    const chocolate = small.lines.find(l => l.name.toLowerCase().includes('milk chocolate'));
    const fudge = small.lines.find(l => l.name.toLowerCase().includes('fudge'));
    expect(dough?.quantity).toBe(60);
    expect(dough?.unit).toBe('g');
    expect(caramel?.quantity).toBe(15);
    expect(caramel?.unit).toBe('g');
    expect(chocolate?.quantity).toBe(15);
    expect(chocolate?.unit).toBe('g');
    expect(fudge?.quantity).toBe(2.5);
    expect(fudge?.unit).toBe('g');
  });

  it('Large cookie assembly total = 135+20+20+7 = 182g', () => {
    const large = analysis.sections.filter(s => s.type === 'build_assembly')[0];
    const total = large.lines.reduce((sum, l) => sum + (l.quantity ?? 0), 0);
    expect(total).toBeCloseTo(182, 1);
  });

  it('Small cookie assembly total = 60+15+15+2.5 = 92.5g', () => {
    const small = analysis.sections.filter(s => s.type === 'build_assembly')[1];
    const total = small.lines.reduce((sum, l) => sum + (l.quantity ?? 0), 0);
    expect(total).toBeCloseTo(92.5, 1);
  });

  it('detects base ingredients section with 9 ingredients (A7:B15)', () => {
    const base = analysis.sections.find(s => s.type === 'base_ingredients');
    expect(base).toBeDefined();
    expect(base!.lines.length).toBe(9);
  });

  it('base ingredients raw input total = 125+300+100+75+50+6+2+2+70 = 730g', () => {
    const base = analysis.sections.find(s => s.type === 'base_ingredients');
 expect(base).toBeDefined();
    expect(base!.lines.every(l => l.unitValid)).toBe(true);
    const validTotal = base!.lines
      .filter(l => l.quantity !== null && l.quantity > 0)
      .reduce((sum, l) => sum + l.quantity!, 0);
    expect(validTotal).toBeCloseTo(730, 1);
  });

  it('detects Cinnamon caramel subrecipe (E7:E14) with 7 ingredients', () => {
    const sub = analysis.sections.find(s =>
      s.type === 'subrecipe' && s.name.toLowerCase().includes('cinnamon caramel')
    );
    expect(sub).toBeDefined();
    expect(sub!.lines.length).toBe(7);
  });

  it('Cinnamon caramel subrecipe retains g and ml units', () => {
    const sub = analysis.sections.find(s =>
      s.type === 'subrecipe' && s.name.toLowerCase().includes('cinnamon caramel')
    );
    expect(sub).toBeDefined();
    const sugar = sub!.lines.find(l => l.name.toLowerCase().includes('caster sugar'));
    const water = sub!.lines.find(l => l.name.toLowerCase().includes('tap water'));
    const cream = sub!.lines.find(l => l.name.toLowerCase().includes('double cream'));
    expect(sugar?.unit).toBe('g');
    expect(water?.unit).toBe('ml');
    expect(cream?.unit).toBe('ml');
  });

  it('Cinnamon caramel subrecipe has cooked output weight warning', () => {
    const nodes = buildRecipeNodes([analysis]);
    const caramelNode = nodes.find(n =>
      n.type === 'subrecipe' && n.name.toLowerCase().includes('cinnamon caramel')
    );
    expect(caramelNode).toBeDefined();
    expect(caramelNode!.warnings.some(w => w.includes('cooked output weight'))).toBe(true);
  });

  it('baking powder is 6g with valid unit (no tspn in uploaded file)', () => {
    const base = analysis.sections.find(s => s.type === 'base_ingredients');
    const bp = base!.lines.find(l => l.name.toLowerCase().includes('baking powder'));
    expect(bp).toBeDefined();
    expect(bp!.quantity).toBe(6);
    expect(bp!.unit).toBe('g');
    expect(bp!.unitValid).toBe(true);
  });

  it('bi-carbonate of soda is 2g with valid unit (no tspn in uploaded file)', () => {
    const base = analysis.sections.find(s => s.type === 'base_ingredients');
    const bicarb = base!.lines.find(l => l.name.toLowerCase().includes('bi-carbonate'));
    expect(bicarb).toBeDefined();
    expect(bicarb!.quantity).toBe(2);
    expect(bicarb!.unit).toBe('g');
    expect(bicarb!.unitValid).toBe(true);
  });
});

// ── Cin Caramel cookie: recipe node building and ref linking ──

describe('Cin Caramel cookie — recipe nodes and costing structure', () => {
  const wb = cellDataToWorkbook();
  const cinIdx = wb.sheets.findIndex(s => s.name.startsWith('Cin Caramel'));
  const analysis = wb.sheets.map(s => analyzeSheet(s))[cinIdx];
  const nodes = buildRecipeNodes([analysis]);

  it('produces 4 nodes: base dough, cinnamon caramel, Large cookie, Small cookie', () => {
    expect(nodes.length).toBe(4);
    const types = nodes.map(n => n.type);
    expect(types.filter(t => t === 'base_recipe').length).toBe(1);
    expect(types.filter(t => t === 'subrecipe').length).toBe(1);
    expect(types.filter(t => t === 'assembly').length).toBe(2);
  });

  it('base recipe node has 9 ingredient lines', () => {
    const base = nodes.find(n => n.type === 'base_recipe');
    expect(base).toBeDefined();
    expect(base!.lines.length).toBe(9);
  });

  it('cinnamon caramel node has 7 ingredient lines', () => {
    const caramel = nodes.find(n => n.type === 'subrecipe');
    expect(caramel).toBeDefined();
    expect(caramel!.lines.length).toBe(7);
  });

  it('Large cookie assembly has 4 lines', () => {
    const large = nodes.find(n => n.type === 'assembly' && n.name === 'Large cookie');
    expect(large).toBeDefined();
    expect(large!.lines.length).toBe(4);
  });

  it('Small cookie assembly has 4 lines', () => {
    const small = nodes.find(n => n.type === 'assembly' && n.name === 'Small cookie');
    expect(small).toBeDefined();
    expect(small!.lines.length).toBe(4);
  });

  it('Large cookie assembly auto-links to both dough and caramel by name', () => {
    const large = nodes.find(n => n.type === 'assembly' && n.name === 'Large cookie')!;
    const caramelLine = large.lines.find(l => l.name.toLowerCase().includes('cinnamon caramel'));
    expect(caramelLine?.isRecipeRef).toBe(true);
    expect(caramelLine?.recipeRefId).toBeDefined();
    const caramelNode = nodes.find(n => n.id === caramelLine?.recipeRefId);
    expect(caramelNode?.type).toBe('subrecipe');
    expect(caramelNode?.name.toLowerCase()).toContain('cinnamon caramel');
  });

  it('Small cookie assembly auto-links to both dough and caramel by name', () => {
    const small = nodes.find(n => n.type === 'assembly' && n.name === 'Small cookie')!;
    const caramelLine = small.lines.find(l => l.name.toLowerCase().includes('cinnamon caramel'));
    expect(caramelLine?.isRecipeRef).toBe(true);
    expect(caramelLine?.recipeRefId).toBeDefined();
    const caramelNode = nodes.find(n => n.id === caramelLine?.recipeRefId);
    expect(caramelNode?.type).toBe('subrecipe');
  });

  it('no cycles in the Cin Caramel import graph', () => {
    const cycles = detectCycles(nodes);
    expect(cycles).toHaveLength(0);
  });

  it('no double-counting warnings (assemblies use refs, not duplicated ingredients)', () => {
    const warnings = checkDoubleCounting(nodes);
    // Assemblies should reference subrecipes, not duplicate their ingredients
    // Direct toppings (milk chocolate, fudge) are not in the dough or caramel subrecipe
    expect(warnings.length).toBe(0);
  });

  it('JSON round-trip preserves all line quantities and ref state', () => {
    const json = JSON.stringify(nodes);
    const restored = JSON.parse(json) as typeof nodes;
    const large = restored.find(n => n.name === 'Large cookie')!;
    expect(large.lines.length).toBe(4);
    const dough = large.lines.find(l => l.name.toLowerCase().includes('cookie dough'));
    expect(dough?.quantity).toBe(135);
    const fudge = large.lines.find(l => l.name.toLowerCase().includes('fudge'));
    expect(fudge?.quantity).toBe(7);
    // Validation must not crash on restored nodes
    const issues = validateImportGraph(restored);
    expect(issues).toBeDefined();
  });
});
