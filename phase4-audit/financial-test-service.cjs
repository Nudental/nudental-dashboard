const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const frontend = path.join(__dirname, '../recovered-frontend');
const tools = process.env.NDASH_PARSER_ROOT || frontend;
const esbuild = require(path.join(tools, 'node_modules/esbuild'));
const serviceFile = path.join(frontend, 'src/services/dentrixNormalizedService.js');
const source = esbuild.transformSync(fs.readFileSync(serviceFile, 'utf8'), { format: 'cjs' }).code;
const serviceScript = new vm.Script(source, {filename: serviceFile});

// Replace transport and the office directory only. All numeric and scope logic
// comes from the same module used by the application, including private helpers.
function financialTestService(ascendApi = {}, locations = {}) {
  const imports = {
    './ascendApi': { ascendApi },
    '../lib/supabase': { supabase: undefined },
    '../constants/offices': { LOCATION_ID_MAP: locations, OFFICE_MAP: {} },
  };
  const module = { exports: {} };
  serviceScript.runInNewContext({
    module,
    require(name) {
      if (!Object.hasOwn(imports, name)) throw new Error('Unmocked service dependency: ' + name);
      return imports[name];
    },
  });
  return module.exports;
}

// Exercise the entire production callback so its guards run before the point is returned.
function loadTrendPoint(source, parser) {
  const traverse = require(path.join(tools, 'node_modules/@babel/traverse')).default;
  const ast = parser.parse(source, {sourceType:'module',plugins:['jsx']});
  let callback;
  traverse(ast, { ObjectProperty(property) {
    if (property.node.key?.name === 'productionAvailable') {
      callback = property.getFunctionParent().node;
    }
  } });
  if (!callback) throw new Error('Financial trend callback missing');
  return vm.runInNewContext('(' + source.slice(callback.start,callback.end) + ')', {
    amount: financialTestService().financialAmount,
    year: 2026, month: 6, startDate: '2026-06-01', endDate: '2026-06-15', monthLabel: () => 'Jun26',
  });
}

// Synthetic dashboard UUIDs and separate practice-management location strings.
const OFFICE = {
  one: '10000000-0000-4000-8000-000000000001',
  two: '10000000-0000-4000-8000-000000000002',
  three: '10000000-0000-4000-8000-000000000003',
  four: '10000000-0000-4000-8000-000000000004',
};
const LOCATION = {
  one: '99000000001001',
  two: '99000000001002',
  three: '99000000001003',
  four: '99000000001004',
};

module.exports = { financialTestService, loadTrendPoint, OFFICE, LOCATION };
