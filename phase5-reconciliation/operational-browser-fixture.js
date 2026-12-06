// Synthetic adapters for the four operational page entry points in the offline browser test.
const office = { id: 'synthetic-a', name: 'Synthetic Office A' };
const user = { id: 'synthetic-user', role: 'super_admin', office_id: office.id };
const permission = () => true;
const officeFixture = new URLSearchParams(location.search).get('offices');
const assigned = officeFixture === 'none' ? [] : officeFixture === 'unmapped' ? [{id:'unmapped-b',name:'Unmapped Synthetic Office'}] : [office];
const none = () => null;
const empty = async () => null;
window.qa = {
  user, offices: assigned, huddles: [], eodFail: false, calls: [], pushes: [],
  collectionsFail: false, huddlesFail: false, hold: null,
};
const chain = (table) => {
  const operations = [];
  const query = new Proxy({}, {
    get(_, method) {
      if (method !== 'then') return (...args) => { operations.push([method, ...args]); return query; };
      return (resolve, reject) => {
        const qa = window.qa;
        qa.calls.push({table, operations});
        let response = {data: [], error: null, count: 0};
        if (table === 'huddles') response = qa.huddlesFail ? {data:null,error:{code:'503'}} : {data:qa.huddles,error:null};
        if (table === 'daily_entries' && qa.eodFail) response = {data:null,error:{code:'503'}};
        if (table === 'daily_entries' && !qa.eodFail && operations.some(op => op[0] === 'maybeSingle')) response.data = null;
        if (table === 'huddles' && qa.hold) qa.hold.then(() => resolve(response), reject);
        else Promise.resolve(response).then(resolve, reject);
      };
    },
  });
  return query;
};
const asc = new Proxy({}, {get(_, method) {
  return async (...args) => {
    const qa = window.qa;
    qa.calls.push({method,args});
    if (method === 'getHuddlePrefill') {
      return {office:{id:qa.prefillWrongOffice ? 'wrong' : args[0].officeId},date:args[0].date,
        sync:{data_as_of:qa.stamp ?? null, ...qa.prefillCoverage}, warnings:qa.prefillWarnings || [],
        office_totals:{production:{actual_mtd:0,goal_monthly:95},collections:{actual_mtd:0},new_patients:{actual_today:qa.prefillCoverage?.metrics?.new_patients_today?.coverage === 'unavailable' ? null : 0}}};
    }
    if (method === 'getCollections') {
      if (qa.collectionsFail) throw new Error('Synthetic 503');
      return {totalCollections:0};
    }
    if (method === 'getProduction') return {netProduction:15};
    if (method === 'getPatients') return {newPatients:0};
    return {};
  };
}});
const channel = {on() {return channel;}, subscribe() {return channel;}};
const entries = {
  supabase: {from:chain,channel:() => channel, removeChannel:none}, ascendApi:asc,
  useAuth:() => ({user,userProfile:user,loading:false,profileLoading:false}),
  useOffice:() => ({offices:window.qa.offices,selectedOfficeId:office.id,officeDisplayName:office.name}),
  useRolePermissions:() => ({hasPermission:permission,loading:false,permissionsMap:{synthetic:true}}),
  useRbacGuard:() => ({canAccess:permission,loading:false}),useNavigate:() => none,
  useHomeNavigation:() => none,useRealtimeSubscription:() => ({isConnected:false}),
  useYearComparison:() => ({selectedYears:[]}), useExecutiveOverview:options => {window.qa.lastCombined=options;return {data:null,loading:false,refetch:none};},
  getAccessibleOffices:async () => window.qa.offices, isOfficeManager:() => false,
  buildExecutiveDateRange:() => ({startDate:'2026-03-01',endDate:'2026-03-07'}),
  getLocationIdByOfficeId:id => id === office.id ? 'synthetic-location' : null,
  getLastNMonths:() => [{year:2026,month:3}], monthLabel:() => 'Mar 2026',
  getOfficeNameById:() => office.name, OFFICE_LIST:[office], LOCATION_ID_MAP:{[office.id]:'synthetic-location'},
  huddleService:{
    async getOrCreateHuddleForDate(id, userId, date) {
      window.qa.calls.push({method:'getOrCreateHuddleForDate',args:[id,userId,date]});
      return {id:'synthetic-huddle'};
    },
    async getHuddleById() {return {id:'synthetic-huddle',status:'draft',providerBlocks:[],checklistItems:[]};},
  },
  offlineQueueService:{isOnline:() => true},
};
export function getAdapter(name) {
  if (Object.hasOwn(entries,name)) return entries[name];
  if (name.startsWith('use')) return () => ({});
  if (/^(get|fetch|generate|load|save|update)/.test(name)) return empty;
  return none;
}
