/* Single eligibility contract for adaptive dispatch, independent of the
 * regular worker's wider training scope. Never expand the dispatch allowlist. */
export const DISPATCH_TIMEFRAMES=Object.freeze(['1d','4h','1h']);
export const ADAPTIVE_DUE_SQL="attempts<3 AND (status='PENDING' OR (status IN ('RUNNING','RETRY') AND lease_until<=now()))";
export const ADAPTIVE_DISPATCH_SCOPE_SQL="source='Bitunix' AND timeframe=ANY($1::text[])";
export async function adaptiveDispatchReadiness(db){
 const q=await db.query("SELECT timeframe,count(*)::int AS n FROM cj_adaptive_research WHERE source='Bitunix' AND "+ADAPTIVE_DUE_SQL+" GROUP BY timeframe ORDER BY timeframe");
 const dueByTimeframe=q.rows.map(r=>({timeframe:r.timeframe,count:Number(r.n)}));
 if(dueByTimeframe.some(r=>!Number.isSafeInteger(r.count)||r.count<0))throw Error('ADAPTIVE_DUE_COUNT');
 const total=dueByTimeframe.reduce((n,r)=>n+r.count,0);
 const eligible=dueByTimeframe.filter(r=>DISPATCH_TIMEFRAMES.includes(r.timeframe)).reduce((n,r)=>n+r.count,0);
 return {due:eligible,regularDue:total,dispatchExcludedDue:total-eligible,dispatchTimeframes:[...DISPATCH_TIMEFRAMES],dueByTimeframe};
}
export async function adaptiveDispatchReady(db){
 return db.query("SELECT 1 FROM cj_adaptive_research WHERE "+ADAPTIVE_DISPATCH_SCOPE_SQL+" AND "+ADAPTIVE_DUE_SQL+" LIMIT 1",[DISPATCH_TIMEFRAMES]);
}
