// Frozen official-source proof from GitHub Actions 46861119950. No synthetic candles.
import {PROTOCOL,EXPANSION_PROTOCOL} from './binance-library.mjs';
const approved={
  "2022-02": {
    "bars": 28,
    "recovered": 3,
    "sequence": "fa70af1570f998e1228dc21333e8a2e1303749ae0f0b6d4f36fd02be0ce2dda3",
    "sources": {
      "2022-02": "a37d675b9669ecf95c3f05d0776841497fdee7e0e77b0db5e65ec9a5aeab97d5",
      "2022-02-26": "b2e492381aa8e64e5d2ca43b011ea7acee77a0ebb8be9b53487fa24dc51f0498",
      "2022-02-27": "d2cc26cf2ee99ae6f1fa58553c3ae37de0c7420d59768f98208a79f2fbd3ba1c",
      "2022-02-28": "3175f055f0f78590e4571dcae9e70d260c200b6d46e3533ecd83a8e71197409f"
    }
  },
  "2022-04": {
    "bars": 30,
    "recovered": 2,
    "sequence": "de60175a1f18fcc16132a6fec767751890aa2fe09a11baf909227d2ff4bbe243",
    "sources": {
      "2022-04": "a8339c3f85b13643b2b8ce2cf89663e3588293e73cad077683024ca01c31b6ce",
      "2022-04-01": "c957820bad225eecbaa901ae63e95754702f1aed30f37d583e7dfab9345aa3cb",
      "2022-04-02": "cecbd0676086ab0dec67cff626ce6cec68ab9e2562d52f9d0354de3db936d3d8"
    }
  }
};
export const XRP_MERGE_VERSION='CJ_BINANCE_XRP_COMPOSITE_V1';
export const XRP_INTEGRATION_VERSION='CJ_BINANCE_XRP_COMPOSITE_INTEGRATION_V1';
export const XRP_KEYS=Object.freeze(Object.keys(approved).map(p=>'data/futures/um/monthly/klines/XRPUSDT/1d/XRPUSDT-1d-'+p+'.zip'));
export function xrpProof(j){
 if(j.symbol!=='XRPUSDT'||j.timeframe!=='1d'||!XRP_KEYS.includes(j.key))return null;
 const period=j.key.slice(-11,-4),p=approved[period],start=Date.parse(period+'-01T00:00:00Z'),end=start+p.bars*86400000;
 if(j.startMs!==start||j.endMs!==end||j.archiveStart!==start||j.archiveEnd!==end||j.bars!==p.bars)throw Error('XRP_TARGET_SCOPE');
 return p;
}
export function repairScope(j,protocol){
 if(protocol===PROTOCOL)return j.symbol==='SOLUSDT'&&/2022-(02|04)\.zip$/.test(j.key)&&['1d','4h','1h','30m','15m'].includes(j.timeframe);
 return protocol===EXPANSION_PROTOCOL&&!!xrpProof(j);
}
export function requireXrpProof(j,sources,merged){
 const p=xrpProof(j);if(!p)return;
 const expected=Object.entries(p.sources);
 if(sources.length!==expected.length||merged.rows.length!==p.bars||merged.recoveredBars!==p.recovered||merged.sequenceSha256!==p.sequence||!expected.every(([period,digest])=>sources.some(s=>s.key==='data/futures/um/'+(period.length===7?'monthly':'daily')+'/klines/XRPUSDT/1d/XRPUSDT-1d-'+period+'.zip'&&s.sha256===digest)))throw Error('XRP_APPROVED_PROOF_CHANGED');
}
