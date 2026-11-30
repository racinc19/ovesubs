// shared.js — Rodriguez Residence Tracker — 100% LIVE from Google Sheet
// NO hardcoded data. Everything pulled from published sheet on every page load.

// Site PIN stored as SHA-256 hash only — plaintext never in source. Change hash here to change PIN.
const SITE_ACCESS_PIN_HASH='03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';
async function checkSitePin(entered){const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(entered));const hex=Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');return hex===SITE_ACCESS_PIN_HASH;}

// 2026-07-08: the old /pub publish (2PACX-1vQew4OQL…) was stopped and 404'd,
// blanking Budget & Schedule. Repointed to the source sheet's live /export
// (Rodriguez Master, publicly shared, CORS-clean) — can't get "unpublished".
// 2026-08-05: the gid-less export serves the FIRST tab in display order — since
// the 2026-08-02 "sov fix" backups that is Contract_backup_before_sov_fix_, a
// stale partial mirror with no %Comp/Invoiced/Paid/Outstanding. The budget page
// silently read that and tracked nothing. Pin to the REAL Budget1 tab BY NAME
// via gviz (tab-order-proof; survives future tabs inserted at the front).
const BUDGET_URL='https://docs.google.com/spreadsheets/d/1RUC_dbWiRjrpBf9L9UKYWQkjQfYPKVK9881uXAwKcS8/gviz/tq?tqx=out:csv&sheet=Budget1';
const SUBS_URL='https://docs.google.com/spreadsheets/d/1RUC_dbWiRjrpBf9L9UKYWQkjQfYPKVK9881uXAwKcS8/gviz/tq?tqx=out:csv&sheet=Subs';
const SCHEDULE_URL='https://docs.google.com/spreadsheets/d/1RUC_dbWiRjrpBf9L9UKYWQkjQfYPKVK9881uXAwKcS8/export?format=csv&gid=1440569226';
const SCHEDULE_FALLBACK_URL='schedule-fallback.csv';

// ── DRAWS STORE (2026-07-17) — monthly draw/invoice rows on Craig's own Cloudflare
// Worker+KV, the SHARED source of truth (was browser-localStorage only, so the owner
// never saw entries). Mirrors the selections store. localStorage is now just a cache:
// pages hydrate FROM the store on load, and writes push TO the store. ──
const DRAWS_STORE_URL='https://ove-selections.racinc19.workers.dev/draws';
// THE construction schedule. The website owns it; the Google Sheet is only ever
// read once, to seed this store. After that the sheet is out of the loop.
const SCHEDULE_STORE_URL='https://ove-selections.racinc19.workers.dev/schedule';
const DRAWS_WRITE_TOKEN='e2b7c83eb4d76edee16503108fb0377482cefc0c'; // matches worker WRITE_TOKEN
// NOTE: the localStorage key literal 'rac_monthly_invoice_rows_v1' is inlined below
// on purpose — accounting.html already declares MONTHLY_ROWS_KEY, so re-declaring it
// here would be a duplicate-const crash. Keep them the same literal string.
// Pull the shared monthly rows into localStorage BEFORE any page renders from them.
var drawsUpdatedAt=null,drawsWriteBusy=false;
async function hydrateMonthlyRowsFromStore(){
  if(drawsWriteBusy)return false;
  try{
    const r=await fetch(DRAWS_STORE_URL,{cache:'no-store'});
    if(!r.ok)throw new Error('draw history read failed: '+r.status);
    const j=await r.json();
    if(j&&Array.isArray(j.data)&&j.data.length){
      drawsUpdatedAt=j.updated_at;
      const next=JSON.stringify(j.data);
      const prev=localStorage.getItem('rac_monthly_invoice_rows_v1');
      localStorage.setItem('rac_monthly_invoice_rows_v1',next);
      if(prev!==null&&prev!==next)window.dispatchEvent(new CustomEvent('ove-monthly-rows-updated',{detail:{rows:j.data}}));
      return true;
    }
  }catch(e){/* offline / first run — fall back to whatever's cached locally */}
  return false;
}
// Push the current monthly rows to the shared store (call after any local edit).
async function saveMonthlyRowsToStore(rows){
  if(drawsWriteBusy||!drawsUpdatedAt)return false;
  drawsWriteBusy=true;
  try{
    const put=await fetch(DRAWS_STORE_URL,{method:'PUT',headers:{'Content-Type':'application/json','X-OVE-Token':DRAWS_WRITE_TOKEN},body:JSON.stringify({data:rows,expected_updated_at:drawsUpdatedAt})});
    if(!put.ok)throw Error('Draws changed or save rejected: '+put.status);
    for(let attempt=0;attempt<5;attempt++){
      const read=await fetch(DRAWS_STORE_URL+'?readback='+Date.now(),{cache:'no-store'});
      if(read.ok){const saved=await read.json();if(JSON.stringify(saved.data)===JSON.stringify(rows)){drawsUpdatedAt=saved.updated_at;return true;}}
      await new Promise(resolve=>setTimeout(resolve,600));
    }
    throw Error('Draws readback mismatch');
  }catch(e){console.error(e);return false;}finally{drawsWriteBusy=false;}
}

// Load shared history when a page opens or explicitly refreshes it.
// Saves retain their readback verification; idle pages do not poll.

const PHASE_NAMES=['deposit','pre construction','site','structural','mechanical rough',
  'exterior sealing','wall/cieling finish','carpentery','equipment/ finishes','landscape',
  'contingency','options'];

// Spelling corrections only — don't rename what's in the sheet
const PHASE_SPELL_FIX={
  'pre construction':'Pre Construction',
  'wall/cieling finish':'Wall/Ceiling Finish',
  'carpentery':'Carpentry',
  'equipment/ finishes':'Equipment/Finishes'
};
// Phase names as they appear in the SCHEDULE tab (different from budget tab)
const SCHEDULE_PHASE_NAMES=['deposit','pre construction','site','structural','mechanical rough',
  'exterior sealing','wall/cieling finish','carpentery','equipment/ finishes','landscape',
  'contingency','options'];
const PHASE_KEYS=PHASE_NAMES.slice();

// Hosted CO document URLs (relative to site root) — used when CO has no docUrl/docLink
const CO_DOC_URLS={
  'CO-001':'change-orders/CO-001.pdf','CO-002':'change-orders/CO-002.pdf','CO-003':'change-orders/CO-003.pdf',
  'CO-004':'change-orders/CO-004.pdf','CO-005':'change-orders/CO-005.pdf','CO-006':'change-orders/CO-006.pdf',
  'CO-007':'change-orders/CO-007.pdf','CO-7.5':'change-orders/CO-7.5.pdf','CO-008':'change-orders/CO-008.pdf','CO-009':'change-orders/CO-009.pdf','CO-010':'change-orders/CO-010.pdf',
  'CO-011':'change-orders/CO-011.pdf','CO-012':'change-orders/CO-012.pdf',
  'CO-013':'change-orders/CO-013.pdf','CO-014':'change-orders/CO-014.pdf',
  'CO-017':'change-orders/CO-017.pdf','CO-018':'change-orders/CO-018.pdf',
  'CO-022':'change-orders/CO-022.pdf',
  'CO-023':'change-orders/CO-023.pdf'
};
function coDocKey(co){const n=(co.num||co.name||'').trim();const m=n.match(/^Change\s+(\d+)$/i);return m?'CO-'+String(parseInt(m[1],10)).padStart(3,'0'):(n.match(/^CO-\d+/i)?n:null);}
// Normalized key for dedupe — CO-XXX or CO-X.Y (e.g. CO-7.5 stays distinct from CO-7)
function coDedupeKey(co){const n=(co.num||co.name||'').trim();const m1=n.match(/^Change\s+(\d+(?:\.\d+)?)$/i);if(m1){const v=m1[1];return v.includes('.')?'CO-'+v:'CO-'+String(parseInt(v,10)).padStart(3,'0');}const m2=n.match(/CO-?(\d+(?:\.\d+)?)/i);if(m2){const v=m2[1];return v.includes('.')?'CO-'+v:'CO-'+String(parseInt(v,10)).padStart(3,'0');}return null;}
function coDocUrl(co){return co.docUrl||co.docLink||((typeof coDedupeKey==='function'?coDedupeKey(co):coDocKey(co))&&CO_DOC_URLS[(typeof coDedupeKey==='function'?coDedupeKey(co):coDocKey(co))]||null);}

let P_START=new Date(2026,1,7);
let P_END=new Date(2027,0,14);
let TOTAL_DAYS=Math.round((P_END-P_START)/864e5);

// ═══ CSV PARSING ═══
function parseCSV(text){
  const rows=[];let cur='',inQ=false,row=[];
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(inQ&&text[i+1]==='"'){cur+='"';i++}else inQ=!inQ}
    else if(c===','&&!inQ){row.push(cur);cur=''}
    else if((c==='\n'||c==='\r')&&!inQ){
      if(c==='\r'&&text[i+1]==='\n')i++;
      row.push(cur);cur='';rows.push(row);row=[]
    }else cur+=c
  }
  if(cur!==''||row.length)row.push(cur);
  if(row.length)rows.push(row);
  return rows
}

function parseAmt(s){
  if(!s)return 0;s=String(s).trim();
  const neg=s.includes('(')||s.startsWith('-');
  const v=parseFloat(s.replace(/[$\s,()%`-]/g,''));
  return isNaN(v)?0:(neg?-Math.abs(v):v)
}
function parsePct(s){
  if(!s)return 0;s=String(s).trim();
  const v=parseFloat(s.replace(/[%\s]/g,''));
  return isNaN(v)?0:v
}
function norm(s){return(s||'').toLowerCase().replace(/\s+/g,' ').trim()}
function daysBetween(a,b){return Math.round((b-a)/864e5)}
function parseDate(s){
  if(!s)return null;s=String(s).trim();
  if(s==='#REF!'||!s)return null;
  const d=new Date(s);
  return isNaN(d.getTime())?null:d
}

// ═══ PARSE BUDGET TAB ═══
function parseBudgetTab(rows){
  let sqft=0,totalBudget=0,totalProfit=0;
  if(rows[2])sqft=parseAmt(rows[2][0])||6993;
  if(rows[3]){
    totalBudget=parseAmt(rows[3][6])||parseAmt(rows[3][2])||parseAmt(rows[3][1])||0;
    totalProfit=parseAmt(rows[3][13])||0
  }
  let totalPaidOverride=0;
  let buildGrossTotals=null;
  let paidCol=5;
  for(let r=0;r<Math.min(5,rows.length);r++){
    const row=rows[r];if(!row)continue;
    for(let c=0;c<Math.min(row.length,15);c++){
      const cell=(row[c]||'').trim().toLowerCase();
      if(cell==='paid'){paidCol=c;break}
    }
  }
  for(let r=1;r<Math.min(14,rows.length);r++){
    const row=rows[r];if(!row||!row[0])continue;
    const a0=(row[0]||'').trim().toLowerCase();
    const a1=(row[1]||'').trim().toLowerCase();
    if(/build gross|^total$/.test(a0)||/build gross|^total$/.test(a1)){
      buildGrossTotals={
        invoiced:parseAmt(row[4]||0),
        paid:parseAmt(row[5]||0),
        outstanding:parseAmt(row[6]||0),
        draftCol:parseAmt(row[7]||0)
      };
      const pv=parseAmt(row[paidCol]||0);
      if(Math.abs(pv)>1000)totalPaidOverride=Math.abs(pv);
      break
    }
  }
  if(totalPaidOverride===0&&rows[3]&&rows[3][5]){
    const v=parseAmt(rows[3][5]);
    if(v>0)totalPaidOverride=Math.abs(v);
  }

  // Parse Change Orders — scan rows until we hit Deposit or a phase (no fixed row cap)
  const changeOrdersFromSheet=[];
  for(let i=4;i<rows.length;i++){
    const r=rows[i];if(!r||!r[0])continue;
    const n=(r[0]||'').trim();
    const nL=norm(n);
    // NOTE: no phase break here — COs live at the BOTTOM of the real Budget1 (rows ~84-100), so scan every row.
    if(!n.match(/^Change\s+\d+/i))continue;
    changeOrdersFromSheet.push({
      num:n,
      desc:(r[1]||'').trim(),
      amount:parseAmt(r[2]),
      pct:parsePct(r[3]),
      invoiced:parseAmt(r[4]),
      paid:parseAmt(r[5]),
      outstanding:parseAmt(r[6]),
      draftCol:parseAmt(r[7]||0),
      status:'approved'
    });
  }

  const phases=[];
  let curPhase=null;
  const seenBudgetPhases={};

  for(let i=4;i<rows.length;i++){
    const r=rows[i];if(!r||!r[0])continue;
    const name=r[0].trim();if(!name)continue;
    const nameL=norm(name);

    // Phase header: name in phase list, subtotal in col B, NOT already seen, no itemized amount in col C
    const hasSubtotal=parseAmt(r[1])>0;
    const hasItemized=parseAmt(r[2])>0;
    if(PHASE_NAMES.includes(nameL)&&!seenBudgetPhases[nameL]&&(hasSubtotal||!hasItemized)){
      seenBudgetPhases[nameL]=true;
      curPhase={
        name:nameL,
        display:PHASE_SPELL_FIX[nameL]||name,
        subtotal:parseAmt(r[1]),
        items:[],
        markupTotal:0,
        paidTotal:0,
        progress:0,
        startDate:null,
        endDate:null
      };
      phases.push(curPhase);
      continue
    }

    if(!curPhase)continue;
    if(nameL==='changes'||/^change\s+\d+/i.test(name))continue; // CO block is NOT budget items
    const vendor=(r[1]||'').trim();
    const itemized=parseAmt(r[2]);     // Contract (col C)
    const pct=parsePct(r[3]);          // %Comp (col D)
    const invoiced=parseAmt(r[4]);     // Invoiced (col E)
    const paid=parseAmt(r[5]);         // Paid (col F)
    const outstanding=parseAmt(r[6]);  // Outstanding (col G)
    const draftCol=parseAmt(r[7]||0);  // Optional col H (e.g. DO / draft order)
    const markup=itemized;

    curPhase.items.push({
      name:name,
      nameNorm:nameL,
      vendor:vendor,
      base:itemized,
      markup:itemized,
      duration:0,
      startDate:null,
      endDate:null,
      progress:pct,
      paid:paid,
      invoiced:invoiced,
      outstanding:outstanding,
      draftCol:draftCol,
      profit:0,
      drawAmounts:[],
      totalDrawnBase:0
    })
  }

  for(const p of phases){
    p.markupTotal=p.items.reduce((s,i)=>s+i.markup,0);
    p.paidTotal=p.items.reduce((s,i)=>s+i.paid,0);
    p.progress=0; // Will be set from schedule
  }

  const headerInfo={sqft,budget:totalBudget,duration:0,completion:''};
  return{phases,headerInfo,changeOrders:changeOrdersFromSheet,totalPaidOverride,buildGrossTotals}
}

// ═══ PARSE SCHEDULE TAB ═══
/** Find header row + column indices — published CSV column order is not guaranteed */
function detectScheduleColumnIndices(rows){
  const idx={trade:0,vendor:1,progress:2,start:4,days:5,finish:6,delay:7};
  let dataStart=7;
  let found=false;
  for(let r=0;r<Math.min(45,rows.length);r++){
    const row=rows[r];
    if(!row||row.length<5)continue;
    const lower=row.map(c=>String(c||'').trim().toLowerCase());
    const hasStart=lower.some(h=>h==='start'||h==='start date');
    const hasFinish=lower.some(h=>h==='finish'||h==='finish date'||h==='end');
    if(!hasStart||!hasFinish)continue;
    dataStart=r+1;
    found=true;
    for(let c=0;c<row.length;c++){
      const h=lower[c];
      if(!h)continue;
      if(h==='trade'||h==='trade name'||h==='task')idx.trade=c;
      else if(h==='vendor'||h==='sub'||h.includes('vendor')||h.includes('subcontractor'))idx.vendor=c;
      else if(h.includes('progress')||h==='% comp'||h==='% complete'||h==='%')idx.progress=c;
      else if(h==='start'||h==='start date')idx.start=c;
      else if((h==='days'||h==='day')&&!h.includes('delay'))idx.days=c;
      else if(h==='finish'||h==='finish date'||h==='end')idx.finish=c;
      else if(h==='delay'||h==='delay days'||(h.includes('delay')&&!h.includes('undelay')))idx.delay=c;
    }
    break;
  }
  if(!found)dataStart=7;
  return{idx,dataStart};
}
function scheduleRowsHaveData(rows){
  if(!Array.isArray(rows)||!rows.length)return false;
  const{idx,dataStart}=detectScheduleColumnIndices(rows);
  let datedRows=0;
  for(let i=dataStart;i<rows.length;i++){
    const r=rows[i];if(!r)continue;
    const trade=String(r[idx.trade]||'').trim();
    const start=String(r[idx.start]||'').trim();
    const finish=String(r[idx.finish]||'').trim();
    if(trade&&(start||finish)){
      datedRows++;
      if(datedRows>=3)return true;
    }
  }
  return false;
}
function parseDelayDays(s){
  const v=parseInt(String(s==null?'':s).trim(),10);
  return isNaN(v)?0:Math.max(0,v);
}

function parseScheduleTab(rows){
  // Default: Row 7+ data — Trade, [B], Progress, [D], Start, Days, Finish, Delay
  const{idx,dataStart:ds}=detectScheduleColumnIndices(rows);

  const tasks=[];
  let earliest=null,latest=null;
  let currentPhase='';
  const seenPhases={};

  for(let i=ds;i<rows.length;i++){
    const r=rows[i];if(!r)continue;
    const gv=c=>(r[c]!==undefined&&r[c]!==null?String(r[c]):'').trim();
    const trade=gv(idx.trade);
    const progressStr=gv(idx.progress);
    const startStr=gv(idx.start);
    const daysStr=gv(idx.days);
    const finishStr=gv(idx.finish);
    const delayStr=gv(idx.delay);

    if(!trade&&!startStr)continue;
    if(trade==='-Duration')continue; // skip summary row

    const vendor=gv(idx.vendor);
    const progress=parsePct(progressStr);
    const start=parseDate(startStr);
    const days=parseInt(daysStr,10)||0;
    const finish=parseDate(finishStr);
    const delay=parseDelayDays(delayStr);

    // Track if this is a phase-level row (first occurrence only)
    const nameL=norm(trade);
    let isPhase=false;
    if(SCHEDULE_PHASE_NAMES.includes(nameL)&&!seenPhases[nameL]){
      isPhase=true;
      seenPhases[nameL]=true;
      currentPhase=nameL;
    }

    if(start&&(!earliest||start<earliest))earliest=start;
    if(finish&&(!latest||finish>latest))latest=finish;
    if(start&&!finish&&(!latest||start>latest))latest=start;

    // Compute duration: use Days column if >0, otherwise calc from start/finish
    let dur=days;
    if(!dur&&start&&finish){dur=Math.max(0,Math.round((finish-start)/864e5))}

    tasks.push({
      name:trade||'',
      nameNorm:nameL,
      vendor:vendor,
      section:currentPhase,
      isPhase:isPhase,
      progress,
      startDate:start,
      duration:dur,
      endDate:finish,
      delay
    })
  }

  // ── Recompute phase dates/duration from actual children ──
  for(let p=0;p<tasks.length;p++){
    if(!tasks[p].isPhase)continue;
    const phaseName=tasks[p].nameNorm;
    let minS=null,maxE=null;
    for(let c=p+1;c<tasks.length;c++){
      if(tasks[c].isPhase)break; // next phase
      const s=tasks[c].startDate,e=tasks[c].endDate;
      if(s&&(!minS||s<minS))minS=s;
      if(e&&(!maxE||e>maxE))maxE=e;
      if(s&&!e&&(!maxE||s>maxE))maxE=s;
    }
    if(minS)tasks[p].startDate=minS;
    if(maxE)tasks[p].endDate=maxE;
    if(minS&&maxE)tasks[p].duration=Math.max(1,Math.round((maxE-minS)/864e5));
  }

  if(earliest){P_START=earliest}
  if(latest){P_END=latest}
  TOTAL_DAYS=Math.max(1,Math.round((P_END-P_START)/864e5));

  return{tasks,earliest,latest}
}

/** Convert the schedule edited on gantt.html into the same task shape used by
    the dashboard. The website store is authoritative after the Gantt is
    published; phase rows are always recomputed from their edited children. */
function parseWebsiteSchedule(data){
  const raw=data&&Array.isArray(data.tasks)?data.tasks:[];
  const tasks=[];
  let currentPhase='';
  let earliest=null,latest=null;
  const localDate=v=>{
    const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!m)return parseDate(v);
    const d=new Date(+m[1],+m[2]-1,+m[3]);d.setHours(0,0,0,0);return d;
  };
  const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};

  for(const row of raw){
    if(!row)continue;
    const name=String(row.name||'').trim();
    if(!name)continue;
    const isPhase=!!row.isPhase;
    const nameNorm=norm(name);
    if(isPhase)currentPhase=nameNorm;
    const start=localDate(row.start);
    const duration=Math.max(0,parseInt(row.days,10)||0);
    const end=start?addDays(start,duration):null;
    const task={
      name,nameNorm,
      vendor:String(row.vendor||''),
      section:isPhase?'':norm(row.section||currentPhase),
      isPhase,
      progress:Math.max(0,Math.min(100,Number(row.progress)||0)),
      startDate:start,
      duration,
      endDate:end,
      delay:parseDelayDays(row.delay),
      status:String(row.status||'')
    };
    tasks.push(task);
    if(!isPhase&&start&&(!earliest||start<earliest))earliest=start;
    if(!isPhase&&end&&(!latest||end>latest))latest=end;
  }

  for(let p=0;p<tasks.length;p++){
    if(!tasks[p].isPhase)continue;
    let minStart=null,maxEnd=null,total=0,count=0;
    for(let c=p+1;c<tasks.length;c++){
      if(tasks[c].isPhase)break;
      const child=tasks[c];
      if(child.startDate&&(!minStart||child.startDate<minStart))minStart=child.startDate;
      if(child.endDate&&(!maxEnd||child.endDate>maxEnd))maxEnd=child.endDate;
      total+=child.progress;count++;
    }
    if(minStart)tasks[p].startDate=minStart;
    if(maxEnd)tasks[p].endDate=maxEnd;
    if(minStart&&maxEnd)tasks[p].duration=Math.max(0,daysBetween(minStart,maxEnd));
    if(count)tasks[p].progress=total/count;
  }

  if(earliest)P_START=earliest;
  if(latest)P_END=latest;
  TOTAL_DAYS=Math.max(1,Math.round((P_END-P_START)/864e5));
  return{tasks,earliest,latest}
}

// ═══ CROSS-REFERENCE BUDGET + SCHEDULE ═══
// Aliases: budget name → schedule name for items that don't match exactly
const NAME_ALIASES={
  'permits':'permit',
  'door':'finish carpentry',
  'base&case':'finish carpentry',
  'door & bath hardware':'finish carpentry',
  'entry stair':'stair',
  'wood stair':'stair',
  'stair labor':'stair'
};

function crossRefBudgetSchedule(budgetPhases,scheduleTasks){
  // Build lookup from schedule
  const taskByPhase={};  // "phaseName|itemName" -> task
  const taskByName={};   // "itemName" -> task (fallback)
  let currentPhase='';

  for(const t of scheduleTasks){
    if(t.isPhase){currentPhase=t.nameNorm}
    if(t.nameNorm){
      taskByName[t.nameNorm]=t;
      if(currentPhase)taskByPhase[currentPhase+'|'+t.nameNorm]=t;
    }
  }

  // Track which schedule tasks got matched
  const matchedTasks=new Set();

  for(const phase of budgetPhases){
    let pStart=null,pEnd=null;

    // Phase-level progress from schedule — this is the source of truth
    const phaseTask=taskByName[phase.name];
    if(phaseTask){
      if(phaseTask.startDate)phase.startDate=phaseTask.startDate;
      if(phaseTask.endDate)phase.endDate=phaseTask.endDate;
      phase.progress=phaseTask.progress;  // Always use schedule progress
      matchedTasks.add(phaseTask)
    }

    // Match budget items to schedule tasks
    const budgetItemNames=new Set();
    for(const item of phase.items){
      budgetItemNames.add(item.nameNorm);
      const alias=NAME_ALIASES[item.nameNorm];
      const t=taskByPhase[phase.name+'|'+item.nameNorm]
        ||(alias?taskByPhase[phase.name+'|'+alias]:null)
        ||taskByName[item.nameNorm]
        ||(alias?taskByName[alias]:null);
      if(t){
        if(t.startDate)item.startDate=t.startDate;
        if(t.endDate)item.endDate=t.endDate;
        if(t.duration)item.duration=t.duration;
        if(t.vendor&&!item.vendor)item.vendor=t.vendor;
        // % COMPLETE resolves from the master sheet's marks (Craig 2026-08-05): the Schedule tab's Progress column is where % complete is actually marked — Budget1's %Comp column is empty, so "budget is always truth" left every item at 0. Budget col D still wins when it carries a real value; otherwise the schedule mark resolves it.
        if(!item.progress&&t.progress)item.progress=t.progress;
        matchedTasks.add(t)
      }
      if(item.startDate&&(!pStart||item.startDate<pStart))pStart=item.startDate;
      if(item.endDate&&(!pEnd||item.endDate>pEnd))pEnd=item.endDate;
    }

    if(!phase.startDate)phase.startDate=pStart;
    if(!phase.endDate)phase.endDate=pEnd;

    // Recalc markup total after adding schedule-only items
    phase.markupTotal=phase.items.reduce((s,i)=>s+i.markup,0);
  }
}

// ═══ BUILD DRAW SCHEDULE FROM BUDGET ═══
// changeOrders: array of CO objects from parseBudgetTab (sheetCOs)
function buildDrawSchedule(phases,changeOrders){
  const today=new Date();
  const curYear=today.getFullYear(),curMon=today.getMonth();
  const curKey=curYear+'-'+String(curMon+1).padStart(2,'0');
  const curDate=new Date(curYear,curMon,1);
  const monthMap={};
  function ensureMo(key,d){if(!monthMap[key])monthMap[key]={month:new Date(d.getFullYear(),d.getMonth(),1),items:[],total:0,paid:0,outstanding:0};}

  for(const p of phases){
    if(p.name==='options'||p.name==='contingency')continue;
    for(const item of p.items){
      const d=item.endDate||item.startDate;
      if(!d)continue;
      const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
      ensureMo(key,d);
      monthMap[key].items.push({name:item.name,vendor:item.vendor,markup:item.markup,paid:item.paid,outstanding:item.outstanding||0,phase:p.display});
      monthMap[key].total+=item.markup;
      monthMap[key].paid+=item.paid;
      monthMap[key].outstanding+=item.outstanding||0;
      // CARRYOVER: past month item with unpaid balance → roll outstanding into current month
      if(key<curKey&&item.outstanding>0){
        ensureMo(curKey,curDate);
        monthMap[curKey].items.push({name:item.name+' [carryover]',vendor:item.vendor,markup:item.outstanding,paid:0,outstanding:item.outstanding,phase:p.display,isCarryover:true});
        monthMap[curKey].total+=item.outstanding;
        monthMap[curKey].outstanding+=item.outstanding;
      }
    }
  }

  // CHANGE ORDERS: approved COs → current month (sheet parse has no approved-date column)
  for(const co of (changeOrders||[])){
    if(!co)continue;
    const status=String(co.status||'').toLowerCase().trim();
    if(status!=='approved')continue;
    const amt=Number(co.amount||0)||0;
    const pd=Number(co.paid||0)||0;
    if(!amt)continue;
    ensureMo(curKey,curDate);
    monthMap[curKey].items.push({name:(co.num||'CO')+(co.desc?' \u2013 '+co.desc:''),vendor:'',markup:amt,paid:pd,phase:'Change Orders',isCO:true});
    monthMap[curKey].total+=amt;
    monthMap[curKey].paid+=pd;
  }

  return Object.keys(monthMap).sort().map(k=>monthMap[k])
}

// ═══ FORMAT HELPERS ═══
function fmt(n){return'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
function fmtK(n){return n>=1e6?'$'+(n/1e6).toFixed(2)+'M':n>=1e3?'$'+(n/1e3).toFixed(0)+'K':fmt(n)}
function fmtDate(d){if(!d)return'—';return(d.getMonth()+1)+'/'+d.getDate()+'/'+d.getFullYear()}
function fmtMo(d){return['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]+' '+d.getFullYear()}
function fmtMoShort(d){return['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]+" '"+String(d.getFullYear()).slice(2)}

// ═══ Schedule / Gantt (dashboard + Gantt pages — one source of truth) ═══
function escHtml(s){
  return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

const SCHEDULE_SKIP_PHASES=['deposit','pre construction'];
function filterScheduleTasksForDisplay(scheduleTasks){
  let skipPhase=false;
  return(scheduleTasks||[]).filter(t=>{
    if(t.isPhase){skipPhase=SCHEDULE_SKIP_PHASES.includes(t.nameNorm);return!skipPhase;}
    return!skipPhase;
  });
}
function scheduleDayStart(d){const x=new Date(d);x.setHours(0,0,0,0);return x;}
/** Finish date including Delay column (days after sheet Finish) — used for hero, Gantt overdue/active */
function taskScheduleEnd(t){
  if(!t)return null;
  const e=t.endDate||t.startDate;
  if(!e)return null;
  const dly=Math.max(0,parseInt(t.delay,10)||0);
  return new Date(e.getTime()+dly*864e5);
}

/** Compact row for 2nd+ trades active the same day (e.g. Slab under Site Utilities) */
function buildHeroConcurrentSubline(t,pending,today){
  pending=pending||{};
  const prog=pending[t.nameNorm]!==undefined?pending[t.nameNorm]:t.progress;
  const te=taskScheduleEnd(t);
  const onTime=!te||te>=today||prog>=100;
  const daysLeft=daysBetween(today,te);
  const daysStr=daysLeft>0?daysLeft+' days left':daysLeft===0?'Due today':'Overdue '+Math.abs(daysLeft)+' days';
  const subCls=onTime?'hero-row-sub on-time':'hero-row-sub off-time';
  return'<div class="'+subCls+'"><div class="hero-sub-left"><span class="hero-sub-name">'+escHtml(t.name)+'</span><span class="hero-sub-vendor">'+escHtml(t.vendor||'')+'</span></div><div class="hero-sub-mid"><span class="hero-sub-pct">'+Math.round(prog)+'%</span><span class="hero-sub-days">'+daysStr+'</span></div><div class="hero-sub-prog"><div class="hero-prog-bar hero-prog-bar-sm"><div class="hero-prog-fill" style="width:'+Math.min(100,prog)+'%"></div></div><span class="hero-sub-pct-lbl">'+Math.round(prog)+'%</span></div></div>';
}

/** @returns {{className:string,html:string}} */
function getPrimarySubcontractorHeroState(scheduleTasks,pending){
  pending=pending||{};
  const today=scheduleDayStart(new Date());
  const nonPhase=(scheduleTasks||[]).filter(t=>!t.isPhase&&t.startDate&&taskScheduleEnd(t));
  const active=nonPhase.filter(t=>t.startDate<=today&&taskScheduleEnd(t)>=today).sort((a,b)=>a.startDate-b.startDate);
  const upcoming=nonPhase.filter(t=>t.startDate>today).sort((a,b)=>a.startDate-b.startDate);
  const cur=active.length?active[0]:upcoming.length?upcoming[0]:null;
  if(!cur)return{className:'hero no-sub',html:'<span style="font-size:13px;color:var(--dim)">No active subcontractor scheduled</span>'};
  const prog=pending[cur.nameNorm]!==undefined?pending[cur.nameNorm]:cur.progress;
  const isActive=cur.startDate<=today&&taskScheduleEnd(cur)>=today;
  const te=taskScheduleEnd(cur);
  const onTime=!te||te>=today||prog>=100;
  const behindBy=Math.max(0,Math.round(daysBetween(te,today)));
  const daysLeft=daysBetween(today,te);
  const daysStr=isActive?(daysLeft>0?daysLeft+' days left':daysLeft===0?'Due today':'Overdue '+Math.abs(daysLeft)+' days'):'Starts '+fmtDate(cur.startDate);
  const cls='hero '+(onTime?'on-time':'off-time');
  let primary='<div class="hero-left"><div class="hero-icon">'+(onTime?'✅':'🚨')+'</div><div><div class="hero-label">Current Subcontractor</div><div class="hero-name">'+escHtml(cur.name)+'</div><div class="hero-vendor">'+escHtml(cur.vendor||'')+'</div></div></div><div class="hero-center"><div class="hero-stat"><div class="hero-stat-val">'+Math.round(prog)+'%</div><div class="hero-stat-lbl">Complete</div></div><div class="hero-div"></div><div class="hero-stat"><div class="hero-stat-val hero-stat-sched">'+daysStr+'</div><div class="hero-stat-lbl">'+(isActive?'Schedule':'Next Up')+'</div></div>'+(!onTime?'<div class="hero-div"></div><div class="hero-stat"><div class="hero-stat-val">'+behindBy+'d</div><div class="hero-stat-lbl">Overdue</div></div>':'')+'</div><div class="hero-right-col"><div class="hero-badge">'+(onTime?'ON SCHEDULE':'BEHIND SCHEDULE')+'</div><div class="hero-prog-wrap"><div class="hero-prog-bar"><div class="hero-prog-fill" style="width:'+Math.min(100,prog)+'%"></div></div><span class="hero-prog-pct">'+Math.round(prog)+'%</span></div></div>';
  primary='<div class="hero-row-primary">'+primary+'</div>';
  let html=primary;
  if(active.length>1){
    let sub='';
    for(let i=1;i<active.length;i++)sub+=buildHeroConcurrentSubline(active[i],pending,today);
    html+='<div class="hero-substack">'+sub+'</div>';
  }
  return{className:cls,html:html};
}

/** Dashboard phase tracker (PHASES + ACTIVITIES rows) — same HTML on index + gantt */
function renderPhaseTrackerHTML(data){
  const phases=(data&&data.phases||[]).filter(p=>p.name!=='options');
  if(!phases.length)return'';

  const now=new Date();
  const today0=new Date(now);today0.setHours(0,0,0,0);
  const scheduleTasks=(data&&data.scheduleTasks)||[];
  const hasSchedule=Array.isArray(scheduleTasks)&&scheduleTasks.length;

  const effectiveEnd=t=>{
    if(!(t&&t.endDate))return null;
    const dly=Math.max(0,parseInt(t.delay)||0);
    return new Date(t.endDate.getTime()+dly*864e5);
  };
  const pctVal=t=>{
    const raw=Number(t&&t.progress);
    const base=isFinite(raw)?Math.max(0,Math.min(100,raw)):0;
    const ee=effectiveEnd(t);
    if(ee&&today0>ee)return 100;
    return base;
  };

  const SIMP=[
    {key:'deposit',label:'Deposit'},
    {key:'site',label:'Site'},
    {key:'structural',label:'Structural'},
    {key:'mechanical',label:'Mechanical'},
    {key:'roof',label:'Roof'},
    {key:'exterior',label:'Exterior'},
    {key:'ceiling',label:'Ceiling'},
    {key:'carpentry',label:'Carpentry'},
    {key:'equipment',label:'Equipment/Finishes'},
    {key:'landscape',label:'Landscape'}
  ];

  const simpTasksFor=(t,k)=>{
    const sec=(t&&t.section)||'';
    const name=(t&&t.nameNorm)||'';
    if(k==='deposit')return sec==='deposit'||sec==='pre construction';
    if(k==='site')return sec==='site';
    if(k==='structural')return sec==='structural';
    if(k==='mechanical')return sec==='mechanical rough';
    if(k==='roof')return name==='roofing'||name==='roofing ';
    if(k==='exterior')return sec==='exterior sealing'&&name!=='roofing'&&name!=='roofing ';
    if(k==='ceiling')return sec==='wall/cieling finish';
    if(k==='carpentry')return sec==='carpentery';
    if(k==='equipment')return sec==='equipment/ finishes';
    if(k==='landscape')return sec==='landscape';
    return false;
  };

  const buildSimp=()=>{
    const nonPhase=scheduleTasks.filter(t=>t&&!t.isPhase&&t.startDate);
    const out=SIMP.map(p=>{
      const tasks=nonPhase.filter(t=>simpTasksFor(t,p.key));
      let start=null,end=null;
      for(const t of tasks){
        if(t.startDate&&(!start||t.startDate<start))start=t.startDate;
        const ee=effectiveEnd(t)||t.endDate||t.startDate;
        if(ee&&(!end||ee>end))end=ee;
      }
      const done=tasks.length?tasks.every(t=>pctVal(t)>=100):false;
      const active=tasks.some(t=>{
        if(!t||!t.startDate)return false;
        const ee=effectiveEnd(t)||t.endDate||t.startDate;
        const inWindow=(t.startDate<=today0)&&(!ee||today0<=ee);
        const pv=pctVal(t);
        return inWindow && pv<100;
      });
      return {key:p.key,label:p.label,tasks,start,end,done,active};
    });
    const activeIdx=out.map((p,i)=>p.active?i:-1).filter(i=>i>=0);

    let idx=-1;
    for(let i=0;i<out.length;i++){
      const p=out[i];
      if(!(p.start&&p.end))continue;
      if(!p.done&&today0>=p.start&&today0<=p.end){idx=i;break;}
    }
    if(idx===-1){
      let best=Infinity;
      for(let i=0;i<out.length;i++){
        const p=out[i];
        if(!p.start)continue;
        const ts=p.start.getTime();
        if(ts>=today0.getTime()&&ts<best){best=ts;idx=i;}
      }
    }
    if(idx===-1){
      idx=0;
      for(let i=0;i<out.length;i++){
        if(!out[i].done){idx=i;break;}
        if(i===out.length-1)idx=i;
      }
    }
    return {list:out,currentIdx:idx,activeIdx};
  };

  const simp=hasSchedule?buildSimp():null;

  let currentIdx=-1;
  let bestActiveStart=-Infinity;
  for(let i=0;i<phases.length;i++){
    const p=phases[i];
    if(!p.startDate)continue;
    const s=new Date(p.startDate);
    if(isNaN(s))continue;
    let active=false;
    if(p.endDate){
      const e=new Date(p.endDate);
      if(!isNaN(e)) active = (now>=s&&now<=e);
      else active = (now>=s);
    }else{
      active = (now>=s);
    }
    if(active){
      const st=s.getTime();
      if(st>=bestActiveStart){bestActiveStart=st;currentIdx=i;}
    }
  }
  if(currentIdx===-1){
    let bestStart=Infinity;
    for(let i=0;i<phases.length;i++){
      const p=phases[i];
      if(!p.startDate)continue;
      const s=new Date(p.startDate).getTime();
      if(!isFinite(s))continue;
      if(s>=now.getTime()&&s<bestStart){bestStart=s;currentIdx=i;}
    }
  }
  if(currentIdx===-1){
    currentIdx=0;
    for(let i=0;i<phases.length;i++){
      if(phases[i].progress<100){currentIdx=i;break;}
      if(i===phases.length-1)currentIdx=i;
    }
  }

  const current=phases[currentIdx];

  let html='';

  html+='<div class="phase-steps"><div class="phase-steps-label">PHASES</div><div class="phase-steps-row">';
  if(simp){
    const minActive=simp.activeIdx&&simp.activeIdx.length?Math.min(...simp.activeIdx):simp.currentIdx;
    simp.list.forEach((p,i)=>{
      const cls=(i<minActive)?'done':((simp.activeIdx||[]).indexOf(i)>=0?'active':(i===simp.currentIdx?'active':''));
      html+=`<div class="phase-step ${cls}" title="${p.label}"></div>`;
    });
    html+='</div><div class="phase-step-all-labels">'+simp.list.map(p=>`<div class="phase-step-all-label">${p.label}</div>`).join('')+'</div></div>';
  }else{
    phases.forEach((p,i)=>{
      const cls=i<currentIdx?'done':(i===currentIdx?'active':'');
      html+=`<div class="phase-step ${cls}" title="${p.display}: ${p.progress.toFixed(0)}%"></div>`;
    });
    html+='</div><div class="phase-step-all-labels">'+phases.map(p=>`<div class="phase-step-all-label">${p.display}</div>`).join('')+'</div></div>';
  }

  {
    const blocks=(simp&&simp.activeIdx&&simp.activeIdx.length)?simp.activeIdx:[simp?simp.currentIdx:currentIdx];
    blocks.forEach((bIdx)=>{
      const items=simp?simp.list[bIdx].tasks:(current&&current.items)||[];
      const label=simp?simp.list[bIdx].label:(current?current.display:'');
      const firstActiveIdx=items.findIndex(it=>{
        if(!it)return false;
        const pv=pctVal(it);
        return pv>0&&pv<100;
      });
      const itemRow=items.map((it)=>{
        const done=it&&pctVal(it)>=100;
        const active=it&&pctVal(it)>0&&pctVal(it)<100;
        const forcedDone=firstActiveIdx>=0 && items.indexOf(it)<firstActiveIdx;
        const cls=(done||forcedDone)?'done':(active?'active':'');
        const name=(it&&it.name)?String(it.name):'';
        const pct=it&&it.progress!=null?Number(it.progress).toFixed(0):'0';
        const title=(name?name:'Item')+': '+pct+'%';
        return `<div class="item-step ${cls}" title="${title.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}"></div>`;
      }).join('');
      if(items.length){
        html+='<div class="item-steps"><div class="item-steps-label">ACTIVITIES — '+label+'</div><div class="item-steps-row">'+itemRow+'</div>'
          +'<div class="item-step-all-labels">'+items.map(it=>`<div class="item-step-all-label">${(it&&it.name)||''}</div>`).join('')+'</div></div>';
      }
    });
  }

  return html;
}

// ═══ SHEET FETCH HARDENING (2026-08-08) ═══
// gviz/export sometimes answers HTTP 200 with an HTML error page — parseCSV then
// yields nothing and pages rendered BLANK with no error (the "renders half the
// time" complaint). Now: retry transient failures, reject non-CSV bodies, and
// fall back to the last-good copy cached in localStorage before giving up.
const SHEET_CACHE_KEY='rac_sheet_cache_v1';
function csvUsable(t){if(typeof t!=='string')return false;const s=t.replace(/^\s+/,'');return s.length>50&&s.charAt(0)!=='<'}
function sheetCacheRead(){try{return JSON.parse(localStorage.getItem(SHEET_CACHE_KEY)||'{}')}catch(e){return {}}}
function sheetCacheWrite(patch){try{const c=sheetCacheRead();Object.assign(c,patch,{at:Date.now()});localStorage.setItem(SHEET_CACHE_KEY,JSON.stringify(c))}catch(e){}}
// A STALLED request must fail, not hang. Without a timeout a slow gviz reply
// never settles, so the retry below never fires, the last-good cache is never
// used, and the page sits on its spinner forever (2026-08-18: gantt/index/budget
// still spinning after 75s while accounting loaded in 2.7s).
const SHEET_FETCH_TIMEOUT_MS=9000;
async function fetchSheetText(url,fetchOpts,attempts,timeoutMs){
  const n=attempts||3;
  const ms=timeoutMs||SHEET_FETCH_TIMEOUT_MS;
  let lastErr=null;
  for(let i=0;i<n;i++){
    let timer=null,ctl=null;
    try{
      try{ctl=(typeof AbortController!=='undefined')?new AbortController():null}catch(e){ctl=null}
      const opts=Object.assign({},fetchOpts||{});
      if(ctl){opts.signal=ctl.signal;timer=setTimeout(function(){try{ctl.abort()}catch(e){}},ms)}
      const r=await fetch(url,opts);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const t=await r.text();
      if(!csvUsable(t))throw new Error('not CSV (HTML error page?)');
      return t;
    }catch(e){
      lastErr=(e&&e.name==='AbortError')?new Error('timed out after '+ms+'ms'):e;
      if(i<n-1)await new Promise(res=>setTimeout(res,400*(i+1)*(i+1)));
    }finally{
      if(timer)clearTimeout(timer);
    }
  }
  throw lastErr||new Error('fetch failed');
}

// ═══ LOAD ALL DATA LIVE ═══
async function loadProjectData(){
  const ts=Date.now();

  const fetchOpts={cache:"no-store",redirect:"follow"};
  const cache=sheetCacheRead();

  // Budget has no local fallback file — retry live, then last-good cache, else
  // throw so the page shows its real error box instead of rendering blank.
  let budgetCSV;
  try{
    budgetCSV=await fetchSheetText(BUDGET_URL+"&_="+ts,fetchOpts,3);
    sheetCacheWrite({budget:budgetCSV});
  }catch(e){
    console.warn('Budget fetch failed:',e.message);
    if(csvUsable(cache.budget)){budgetCSV=cache.budget;console.warn('Using last-good cached budget copy.')}
    else throw new Error('Budget tab unavailable: '+e.message);
  }

  const budgetRows=parseCSV(budgetCSV);
  const{phases,headerInfo,changeOrders:sheetCOs,totalPaidOverride,buildGrossTotals}=parseBudgetTab(budgetRows);
  if(!phases||!phases.length)throw new Error('Budget tab parsed empty — wrong tab or error page served.');

  // Schedule: the shared website store edited by gantt.html is authoritative.
  // The old Google Sheet is only a seed/fallback when that store is unavailable
  // or has never been published.
  let scheduleTasks=[];
  let websiteSchedule=null;
  try{
    const r=await fetch(SCHEDULE_STORE_URL+"?_="+ts,fetchOpts);
    if(!r.ok)throw new Error('schedule store said '+r.status);
    const j=await r.json();
    websiteSchedule=j&&j.data&&Array.isArray(j.data.tasks)&&j.data.tasks.length?j.data:null;
    if(websiteSchedule)sheetCacheWrite({scheduleStore:websiteSchedule});
  }catch(e){console.warn('Website schedule fetch failed:',e.message)}
  if(!websiteSchedule&&cache.scheduleStore&&Array.isArray(cache.scheduleStore.tasks)&&cache.scheduleStore.tasks.length){
    console.warn('Using last-good website schedule cache.');
    websiteSchedule=cache.scheduleStore;
  }
  if(websiteSchedule){
    scheduleTasks=parseWebsiteSchedule(websiteSchedule).tasks;
  }else{
    let scheduleCSV='';
    try{
      scheduleCSV=await fetchSheetText(SCHEDULE_URL+"&_="+ts,fetchOpts,2);
      sheetCacheWrite({schedule:scheduleCSV});
    }catch(e){console.warn('Sheet schedule fetch failed:',e.message)}
    let scheduleRows=scheduleCSV?parseCSV(scheduleCSV):[];
    if(!scheduleRowsHaveData(scheduleRows)&&csvUsable(cache.schedule)){
      console.warn('Live sheet schedule unusable; trying last-good cached copy.');
      scheduleRows=parseCSV(cache.schedule);
    }
    if(!scheduleRowsHaveData(scheduleRows)){
      console.warn('Loading local schedule fallback.');
      try{
        const fallbackCSV=await fetchSheetText(SCHEDULE_FALLBACK_URL+"?_="+ts,fetchOpts,2);
        scheduleRows=parseCSV(fallbackCSV);
      }catch(e){console.warn('Schedule fallback also failed:',e.message);scheduleRows=[]}
    }
    if(scheduleRowsHaveData(scheduleRows))scheduleTasks=parseScheduleTab(scheduleRows).tasks;
  }

  crossRefBudgetSchedule(phases,scheduleTasks);

  let baseBudget=0,basePaid=0;
  for(const p of phases){
    if(p.name==='options'||p.name==='contingency')continue;
    baseBudget+=p.markupTotal;
    basePaid+=p.paidTotal;
  }
  let totalBudget=baseBudget,totalPaid=basePaid;

  let coApprovedAmt=0,coPaidTotal=0;
  for(const co of (sheetCOs||[])){
    if(!co)continue;
    const status=String(co.status||'').toLowerCase().trim();
    if(status==='approved'){
      coApprovedAmt+=Number(co.amount||0)||0;
      coPaidTotal+=Number(co.paid||0)||0;
    }
  }
  totalBudget+=coApprovedAmt;
  totalPaid+=coPaidTotal;
  if(totalPaidOverride>0)totalPaid=totalPaidOverride;
  const totals={totalBudget,totalPaid,baseBudget,basePaid,progress:totalBudget>0?(totalPaid/totalBudget*100):0};

  const main={phases,headerInfo,totals,scheduleTasks,sheetCOs,buildGrossTotals};
  const draws=buildDrawSchedule(phases,sheetCOs);

  return{main,draws,totals}
}

function getBudgetData(){
  return{phases:[],headerInfo:{sqft:6993,budget:0,duration:0,completion:''}}
}

// ═══ IndexedDB Photo Store ═══
const PHOTO_DB='rodriguez_photos';
const PHOTO_STORE='photos';
let _photoDB=null;

function openPhotoDB(){
  if(_photoDB)return Promise.resolve(_photoDB);
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(PHOTO_DB,1);
    req.onupgradeneeded=e=>{e.target.result.createObjectStore(PHOTO_STORE)};
    req.onsuccess=e=>{_photoDB=e.target.result;resolve(_photoDB)};
    req.onerror=e=>reject(e.target.error)
  })
}

function savePhoto(key,dataUrl){
  return openPhotoDB().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(PHOTO_STORE,'readwrite');
    tx.objectStore(PHOTO_STORE).put(dataUrl,key);
    tx.oncomplete=()=>resolve(key);
    tx.onerror=e=>reject(e.target.error)
  }))
}

function getPhoto(key){
  return openPhotoDB().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(PHOTO_STORE,'readonly');
    const req=tx.objectStore(PHOTO_STORE).get(key);
    req.onsuccess=()=>resolve(req.result||null);
    req.onerror=e=>reject(e.target.error)
  }))
}

function getPhotos(keys){
  if(!keys||!keys.length)return Promise.resolve([]);
  return openPhotoDB().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(PHOTO_STORE,'readonly');
    const store=tx.objectStore(PHOTO_STORE);
    const results=[];
    let done=0;
    keys.forEach((key,i)=>{
      const req=store.get(key);
      req.onsuccess=()=>{results[i]=req.result||null;if(++done===keys.length)resolve(results)};
      req.onerror=()=>{results[i]=null;if(++done===keys.length)resolve(results)}
    })
  }))
}

function deletePhotos(keys){
  if(!keys||!keys.length)return Promise.resolve();
  return openPhotoDB().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(PHOTO_STORE,'readwrite');
    const store=tx.objectStore(PHOTO_STORE);
    keys.forEach(k=>store.delete(k));
    tx.oncomplete=()=>resolve();
    tx.onerror=e=>reject(e.target.error)
  }))
}

function compressImage(dataUrl,maxW,quality){
  maxW=maxW||1200;quality=quality||0.7;
  return new Promise(resolve=>{
    const img=new Image();
    img.onload=()=>{
      let w=img.width,h=img.height;
      if(w>maxW){h=Math.round(h*maxW/w);w=maxW}
      const c=document.createElement('canvas');c.width=w;c.height=h;
      c.getContext('2d').drawImage(img,0,0,w,h);
      resolve(c.toDataURL('image/jpeg',quality))
    };
    img.src=dataUrl
  })
}

function genPhotoKey(){return 'p_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}
