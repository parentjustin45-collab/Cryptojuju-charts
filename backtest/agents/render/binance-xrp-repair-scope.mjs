// Frozen official-source proof from GitHub Actions 46861119950. No synthetic candles.
import {PROTOCOL,EXPANSION_PROTOCOL,COHORT3_PROTOCOL} from './binance-library.mjs';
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
      "2022-04": "a8339c3f85b13643b2b8ce2cf89663e3588293e73cad077783024ca01c31b6ce",
      "2022-04-01": "c957820bad225eecbaa901ae63e95754702f1aed30f37d583e7dfab9345aa3cb",
      "2022-04-02": "cecbd0676086ab0dec67cff626ce6cec68ab9e2562d52f9d0354de3db936d3d8"
    }
  }
};
// Frozen 4H proof copied from official diagnostic 46991448259.
const approved4h={
  "2022-02": {
    "bars": 168,
    "recovered": 18,
    "sequence": "01e7d32c719fc28d7a907540c88506f945eb5a6e9a6fa7b5f49462e7d60269d1",
    "sources": {
      "2022-02": "1bee39113106f509562ba174f3b5529ed96e818680110f6e5b5122ca4d172662",
      "2022-02-26": "2e5fe309aa22012df3cd22bfbb873f793d0fd3e1d39e67a13bc5139e8f6bf92b",
      "2022-02-27": "7affa96bf59c395aabbb1591a6b5710bc3abc3df77324df7cbbb61a9bf9ef3dc",
      "2022-02-28": "e0a707efb76c42dfbb2fd89b17710ff4b0d522e98f64aced2ed2bf9c595f385c"
    }
  },
  "2022-04": {
    "bars": 180,
    "recovered": 12,
    "sequence": "38e16f48057fc17a52db4af9bef0de4217ae357a672905bedde414f1323b2cd0",
    "sources": {
      "2022-04": "982ff5dcc00ee3ef316763bfa439ec385e5b323582d36504f7935294e2cd2e10",
      "2022-04-01": "9f19d3be8e9dd391d9eff24e6c8dcfed92f25db17cd81c385424e03c0de01211",
      "2022-04-02": "528f233b8eaeb86193f9a1fb11aa47c431e3de3e7cbcd27fb7026b041ac3d839"
    }
  }
};
// Frozen 1H official source proof from diagnostic 47068528355.
const approved1h={
  "2022-02": {
    "bars": 672,
    "recovered": 72,
    "sequence": "e899093203e431e8577b5eb4f150a58d4dd6b761a3cbb59f14c69b51967b4bf0",
    "sources": {
      "2022-02": "00f9537c6a7518307e24e5ab539cab76fadca6d07550eb1e0f68de915d985d63",
      "2022-02-26": "d419516ba374ab4200f4d4817748545c4ce7e49aac657086bebd1220abbf12c8",
      "2022-02-27": "b09dbb334e5951ed1fed51ceb65cdbb6a061b2d6212b9f67e4a957f9e683a433",
      "2022-02-28": "0e6587a0fd2c66e5716d7d6457cbb10ab8ce4e2b9bd52497e33c9cd49f6de351"
    }
  },
  "2022-04": {
    "bars": 720,
    "recovered": 48,
    "sequence": "6164c05a2411964458eaf9ee2007bdc9582254d09e6e129b80a743698d2e208b",
    "sources": {
      "2022-04": "3fa8979cfeff750a2a3f8c5087dd4616d35bf2d9314a8b0e5a5771352375bae2",
      "2022-04-01": "df4d9cca7b11d850ce0fa8d6dcd43dbf29a354c2a15446d80e1fa4dd4a4a59dd",
      "2022-04-02": "98e3150b8510696a1d26fc948e9ad4d80b427ebcd791bf11263ac302cd66aa36"
    }
  }
};
// Frozen 30M official proof from CI 47141356650.
const approved30m={
  "2022-02": {
    "bars": 1344,
    "recovered": 144,
    "sequence": "fcbdb62a2fc8210bad3a8f58932d67d0abd3d3b79676f4df76a9358db2b266bb",
    "sources": {
      "2022-02": "41e26dcaa66b498b440ced503772e0047bdcb980827531b0dbc29a0a672ec377",
      "2022-02-26": "b4c6e2e1f7bab1ac31fae78a192e77e376b068597f2dd4ede276d8dad043aa8b",
      "2022-02-27": "6dca19b25aeeb162b4ce567048b28a47b7daeb657dca4a1968220993c9ff63cc",
      "2022-02-28": "723adf46463a55f3f374bdd98e4bac1d22ae9a928315ffd865cb7698bbd46a86"
    }
  },
  "2022-04": {
    "bars": 1440,
    "recovered": 96,
    "sequence": "a59446a5b35498797cf89fabc9d7bea8c0a99bd17a22eb455cdab810c8a16967",
    "sources": {
      "2022-04": "113b8528c6348284b8d71ce29bbe4ac9bf4b95ec3a329c2b3040a86f8504c18a",
      "2022-04-01": "b37cda411187cde4617dfc051a5c34d3b34b6c1d9fe69a306986e68ad8b0deb4",
      "2022-04-02": "76a41da42438407a7500899b69197d4e9b7f9a5a3536861ee19a4b5230ffc4b5"
    }
  }
};
// Frozen 15M proof from official diagnostic 47256176176.
const approved15m={
  "2022-02": {
    "bars": 2688,
    "recovered": 288,
    "sequence": "15f64ae295bc58e2c314c7d75aa1b66084b95c55b28a496d1942daa16fc11e9e",
    "sources": {
      "2022-02": "414ef8ee88fee57433da7f3c9fdca085706195f9afde64b0361c4d7d50e9f6cd",
      "2022-02-26": "8be2158e4853e5b89e9ffb837d7e8078436e70a8979d27361dc825da1f5f63f4",
      "2022-02-27": "827d7c0b99406553e9616316c4ad3c2632d8fbc76f1af8a2b91f839dc8f9c486",
      "2022-02-28": "ab5dbf253c8f9e408f05d142b9e2b428386e23d6776673c2d6bac958080430df"
    }
  },
  "2022-04": {
    "bars": 2880,
    "recovered": 192,
    "sequence": "4524c4186a87deaf4997c79ab11d590e0449c23da2b940c3b14886a00a5e5ea1",
    "sources": {
      "2022-04": "82d57390fc80e0edf14732db6e407babd9baaf984d5047e081255b64d0ec7aa2",
      "2022-04-01": "c901e9862a7fb0f7f219e05b17e263018beb97093d592c3de56a64ef719afbfa",
      "2022-04-02": "f6209842cd3384a0975d97243db67ce7a3800bf368a49667e92b37510022d519"
    }
  }
};
export const XRP_MERGE_VERSION='CJ_BINANCE_XRP_COMPOSITE_V1';
export const XRP_INTEGRATION_VERSION='CJ_BINANCE_XRP_COMPOSITE_INTEGRATION_V1';
export const XRP_KEYS=Object.freeze([['1d',approved],['4h',approved4h],['1h',approved1h],['30m',approved30m],['15m',approved15m]].flatMap(([tf,proof])=>Object.keys(proof).map(p=>'data/futures/um/monthly/klines/XRPUSDT/'+tf+'/XRPUSDT-'+tf+'-'+p+'.zip')));
export function xrpProof(j){
 if(j.symbol!=='XRPUSDT'||!['1d','4h','1h','30m','15m'].includes(j.timeframe)||!XRP_KEYS.includes(j.key))return null;
 const period=j.key.slice(-11,-4),p=({ '1d':approved,'4h':approved4h,'1h':approved1h,'30m':approved30m,'15m':approved15m }[j.timeframe])[period],start=Date.parse(period+'-01T00:00:00Z'),end=start+p.bars*({'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000}[j.timeframe]);
 if(j.startMs!==start||j.endMs!==end||j.archiveStart!==start||j.archiveEnd!==end||j.bars!==p.bars)throw Error('XRP_TARGET_SCOPE');
 return p;
}
export function repairScope(j,protocol){
 if(protocol===PROTOCOL)return j.symbol==='SOLUSDT'&&/2022-(02|04)\.zip$/.test(j.key)&&['1d','4h','1h','30m','15m'].includes(j.timeframe);
 return protocol===EXPANSION_PROTOCOL?!!xrpProof(j):protocol===COHORT3_PROTOCOL&&!!dec04ArchiveProof(j);
}
export function requireXrpProof(j,sources,merged){
 const p=xrpProof(j);if(!p)return;
 const expected=Object.entries(p.sources);
 if(sources.length!==expected.length||merged.rows.length!==p.bars||merged.recoveredBars!==p.recovered||merged.sequenceSha256!==p.sequence||!expected.every(([period,digest])=>sources.some(s=>s.key==='data/futures/um/'+(period.length===7?'monthly':'daily')+'/klines/XRPUSDT/'+j.timeframe+'/XRPUSDT-'+j.timeframe+'-'+period+'.zip'&&s.sha256===digest)))throw Error('XRP_APPROVED_PROOF_CHANGED');
}

// Exact official-source proof from diagnostic CI 47411761193. Only four Daily archives.
const dec04Approved=Object.freeze({
  "data/futures/um/monthly/klines/LTCUSDT/1d/LTCUSDT-1d-2022-02.zip": {
    "bars": 28,
    "recovered": 3,
    "sequence": "6aa6f77f7dc634e7b4b85e5fb9cbb8021308eabd70678e275356da75af8daff3",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/1d/LTCUSDT-1d-2022-02.zip": "b3335bc23b05bc2ab23a0eccb9dd57a19590b1bac57948c0d44cd9a6a54a6464",
      "data/futures/um/daily/klines/LTCUSDT/1d/LTCUSDT-1d-2022-02-26.zip": "2b9e2d68d430e393804b2f6f5da5dd1b6249323d61ceef68efc0bdb6b254d28e",
      "data/futures/um/daily/klines/LTCUSDT/1d/LTCUSDT-1d-2022-02-27.zip": "445ae8e665ff835c8e950edb98d49ebad285090ba1c44eb6eb98af4eb80f2383",
      "data/futures/um/daily/klines/LTCUSDT/1d/LTCUSDT-1d-2022-02-28.zip": "ce9814b2ac54a5095562d6b9e3e627c948138973d3d610d795b481002d95de41"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/1d/LTCUSDT-1d-2022-04.zip": {
    "bars": 30,
    "recovered": 2,
    "sequence": "01bda969e80a98a1c69c890817e7b748ad98cd0f7d37e01fe7995ac84c44f7cb",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/1d/LTCUSDT-1d-2022-04.zip": "2f2dd8f5f0e7727b4642cb3f4dd76d1af575e05a18666719046e354f826b5f67",
      "data/futures/um/daily/klines/LTCUSDT/1d/LTCUSDT-1d-2022-04-01.zip": "1c269aa8c1945ce86be5b2367b7f6e129f2b8567e5ab3f9d561efa1e76a4e70e",
      "data/futures/um/daily/klines/LTCUSDT/1d/LTCUSDT-1d-2022-04-02.zip": "6ffbe22b9b2cdad227fe6bb68222e0211b0427b7e7f160f9ccce57a715c24051"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/1d/TRXUSDT-1d-2022-02.zip": {
    "bars": 28,
    "recovered": 3,
    "sequence": "76bdecf75f7b097efa491f35337287ea73625da0acbf677fb5bcadce9aade2ff",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/1d/TRXUSDT-1d-2022-02.zip": "1745dd0045d6b9ebb03fa259e729ef7f84cfa69c0d850ca94e60e2a2ec0a9039",
      "data/futures/um/daily/klines/TRXUSDT/1d/TRXUSDT-1d-2022-02-26.zip": "f032a1fb5332c9fb07cf6df210847a788acab9e052b2736831c1fe675893577b",
      "data/futures/um/daily/klines/TRXUSDT/1d/TRXUSDT-1d-2022-02-27.zip": "4d3d1998c07d4d3fc9eb3745a3443132044425bb4e1556ccac8300fe9d98c4ea",
      "data/futures/um/daily/klines/TRXUSDT/1d/TRXUSDT-1d-2022-02-28.zip": "7440438c8c833173a0315d3ea4762f40108f5d956467724cde1b5c127c11c160"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/1d/TRXUSDT-1d-2022-04.zip": {
    "bars": 30,
    "recovered": 2,
    "sequence": "1008fa391b9e070a356a14e71f52a61a9d26dd4bbc7ae6a34560ff2051dcb221",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/1d/TRXUSDT-1d-2022-04.zip": "60bf80dcd95d025799958411b446f99ce3761308921ed7d90e6b7ae7430b0258",
      "data/futures/um/daily/klines/TRXUSDT/1d/TRXUSDT-1d-2022-04-01.zip": "6275304d98d8fc105eb42dc5b6732e337c046e181643077bc8ddedde6c87a6cb",
      "data/futures/um/daily/klines/TRXUSDT/1d/TRXUSDT-1d-2022-04-02.zip": "0260047ce9c4d941d04c978e7b399cb52cefc62b451e308e12683c6f95afc0d6"
    }
  }
});
// Additional exact 4h proofs, official source diagnostic CI 47477093200.
const ltc4hApproved=Object.freeze({
  "data/futures/um/monthly/klines/LTCUSDT/4h/LTCUSDT-4h-2022-02.zip": {
    "bars": 168,
    "recovered": 18,
    "sequence": "08d1272b565bd15e10b5840dcbbe71c3095b6578f2940ae947c1d77da83c953b",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/4h/LTCUSDT-4h-2022-02.zip": "8f6e67bf6eb5c6fb73d008244369c6d3ffefae3a4c361b70dd82af63907089d0",
      "data/futures/um/daily/klines/LTCUSDT/4h/LTCUSDT-4h-2022-02-26.zip": "0ae021faecb647617a559e3bde353ae231a1c2ff9ea0cb8d3314791edcd9f9f8",
      "data/futures/um/daily/klines/LTCUSDT/4h/LTCUSDT-4h-2022-02-27.zip": "2c421741ca2f0f53b0b50cb546467cd15392d8e2a5f8af114038a3ba9cbd75cf",
      "data/futures/um/daily/klines/LTCUSDT/4h/LTCUSDT-4h-2022-02-28.zip": "b51582c57d4913c6c630178b30b739d1df0a6580542fa54509c6df13c87c561b"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/4h/LTCUSDT-4h-2022-04.zip": {
    "bars": 180,
    "recovered": 12,
    "sequence": "d61cdd155d8712689a5377913501332740f773a6613a40b6b933e4782d2557db",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/4h/LTCUSDT-4h-2022-04.zip": "2f16d1a691a0434f59273c872084133fb063bbed4e79272ff392b304b99e4414",
      "data/futures/um/daily/klines/LTCUSDT/4h/LTCUSDT-4h-2022-04-01.zip": "b6e509a1adcc39c8813250eec6ad14a83c7bff5a2780e045ef339cd990e98a3f",
      "data/futures/um/daily/klines/LTCUSDT/4h/LTCUSDT-4h-2022-04-02.zip": "dd44db5f7614e7fa90fb613b3e354c98c19a1adb876055f74627fcb2243479a1"
    }
  }
});
export const LTC_4H_KEYS=Object.freeze(Object.keys(ltc4hApproved));
// Four additional exact proofs, diagnostic 47536254767.
const dec05Approved=Object.freeze({
  "data/futures/um/monthly/klines/TRXUSDT/4h/TRXUSDT-4h-2022-02.zip": {
    "bars": 168,
    "recovered": 18,
    "sequence": "514ae6f531344b461bd89e2aca613660030a0e61cab881a3420d43230b0d40cf",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/4h/TRXUSDT-4h-2022-02.zip": "881e873be9701a1835cf411c52046a9fde9d111c3f5d758da96954359bca0783",
      "data/futures/um/daily/klines/TRXUSDT/4h/TRXUSDT-4h-2022-02-26.zip": "4a1144b37455852f8acb64b7af228f240586cd31a05d7614374b61bd10835182",
      "data/futures/um/daily/klines/TRXUSDT/4h/TRXUSDT-4h-2022-02-27.zip": "34bec67c914fe76ce4759e39e13f9994598f97d131587baf7377522fa790c2df",
      "data/futures/um/daily/klines/TRXUSDT/4h/TRXUSDT-4h-2022-02-28.zip": "71f30a9e88c49ff022208d565f2e421797a1ca9f728392a8663be06ce115b0ff"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/4h/TRXUSDT-4h-2022-04.zip": {
    "bars": 180,
    "recovered": 12,
    "sequence": "afb872b11c50a1fb51e59fd4755d08043ae5e1961a64581d3acc513ae443fc64",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/4h/TRXUSDT-4h-2022-04.zip": "d4e88092508b9eeaf7bc03cb89f3ac2aab6a8490e5833e3af5335d34113c2294",
      "data/futures/um/daily/klines/TRXUSDT/4h/TRXUSDT-4h-2022-04-01.zip": "f0e8d4e5a95a8e171ac108c5d6e1540fcfc84ea6efcaa58a440e1b42be496f02",
      "data/futures/um/daily/klines/TRXUSDT/4h/TRXUSDT-4h-2022-04-02.zip": "9a0920ebb0da2a25a6756180183d756d726a8134e3364aebbaef811c5df4852a"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/1h/LTCUSDT-1h-2022-02.zip": {
    "bars": 672,
    "recovered": 72,
    "sequence": "e47cb32a8468f63f309542fd784b87dd1f91e428627980662c185ac5f5957b25",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/1h/LTCUSDT-1h-2022-02.zip": "530edd9825fbaa53389576163d0e8954738def451398b5f5bba4f98182c50699",
      "data/futures/um/daily/klines/LTCUSDT/1h/LTCUSDT-1h-2022-02-26.zip": "426ccd90cb2b9c17da9fc1ad4e7eb07067764a332066a8e7ec75c88e6ffcce18",
      "data/futures/um/daily/klines/LTCUSDT/1h/LTCUSDT-1h-2022-02-27.zip": "5234c4c09c5347651c50813a2070111e920b261807ad6d3554946b9ae4a7f367",
      "data/futures/um/daily/klines/LTCUSDT/1h/LTCUSDT-1h-2022-02-28.zip": "2516ad0fd306c2754ca3b341508b9a5df3beb607d8d25114359ba80a4d3beca1"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/1h/LTCUSDT-1h-2022-04.zip": {
    "bars": 720,
    "recovered": 48,
    "sequence": "2667e49f9b53871930c4ecb536e1896d99a841d5a44829bb205ac932cc19eacb",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/1h/LTCUSDT-1h-2022-04.zip": "6c556dcf847b48ca020b56ab6c3e375a8e940b9c916d9f55c5b213488e5c9df8",
      "data/futures/um/daily/klines/LTCUSDT/1h/LTCUSDT-1h-2022-04-01.zip": "b1dd41d59f59a6ebe3d625de71db3bb2f88717f526ba5d2e0fb04ba7aa8da9fa",
      "data/futures/um/daily/klines/LTCUSDT/1h/LTCUSDT-1h-2022-04-02.zip": "3c9631ea621728f3ae38885dec7ac8276956fd8a4f45e8b71de0c6016e84559b"
    }
  }
});
export const DEC05_KEYS=Object.freeze(Object.keys(dec05Approved));
// Two exact TRX 1h proofs from diagnostic 47548223605.
const trx1hApproved=Object.freeze({
  "data/futures/um/monthly/klines/TRXUSDT/1h/TRXUSDT-1h-2022-02.zip": {
    "bars": 672,
    "recovered": 72,
    "sequence": "1790875579dc8a224dfc992522ca09ba921042c47518b4b316214bcc4724002c",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/1h/TRXUSDT-1h-2022-02.zip": "e960c9147b5c0ca10439ce2c9572015ba408d7f2c0ce6b4854878eee49c708cc",
      "data/futures/um/daily/klines/TRXUSDT/1h/TRXUSDT-1h-2022-02-26.zip": "759a23741ae937d6f7918ee7372173cb97f2e16a397f0a1e1477d44eab1fa876",
      "data/futures/um/daily/klines/TRXUSDT/1h/TRXUSDT-1h-2022-02-27.zip": "bdc5369cebe7a63a432a9a16e4a8a43300eed198dd343f1121ba6793c18572ed",
      "data/futures/um/daily/klines/TRXUSDT/1h/TRXUSDT-1h-2022-02-28.zip": "5febb713808bca3f504d479715ccb364c014784561f4235aa28a38ec4816797b"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/1h/TRXUSDT-1h-2022-04.zip": {
    "bars": 720,
    "recovered": 48,
    "sequence": "b42192618e3522b57f15f44e3180338e6acc8bcbad3d8236a9c9c761b156bf81",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/1h/TRXUSDT-1h-2022-04.zip": "783ac2ccb4609fc86765deef2a763628f0d73c8cfc306d2490b5d5f2b3546a84",
      "data/futures/um/daily/klines/TRXUSDT/1h/TRXUSDT-1h-2022-04-01.zip": "85fa3f5e3e95b478928da74b59d70ea4ed0448c9bfbfa1e46e6769f23cce5df2",
      "data/futures/um/daily/klines/TRXUSDT/1h/TRXUSDT-1h-2022-04-02.zip": "c4687e5079493323757930738f1b36f959610174d20f4a18b9db3997bf2f483d"
    }
  }
});
export const TRX_1H_KEYS=Object.freeze(Object.keys(trx1hApproved));
// Two exact LTC 30m proofs from diagnostic 47595213256.
const ltc30mApproved=Object.freeze({
  "data/futures/um/monthly/klines/LTCUSDT/30m/LTCUSDT-30m-2022-02.zip": {
    "bars": 1344,
    "recovered": 144,
    "sequence": "383d2a77cbc2d6218d6c541190c8ec1a0967118ec6c58f62e0ac96618ddf49f9",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/30m/LTCUSDT-30m-2022-02.zip": "87b0af341aff1a364fe908965f31dcf2967cf773ad6b0e67d38767feeb35b567",
      "data/futures/um/daily/klines/LTCUSDT/30m/LTCUSDT-30m-2022-02-26.zip": "96b2d2614379c3a95126331377708a6c3200323cbb12bf8d786e0f583d320bf6",
      "data/futures/um/daily/klines/LTCUSDT/30m/LTCUSDT-30m-2022-02-27.zip": "49efac2850bf8428c85eb55878575b9e96518b7b5808331ba3a481e8191f9c84",
      "data/futures/um/daily/klines/LTCUSDT/30m/LTCUSDT-30m-2022-02-28.zip": "f360d929c6c1858d6f1fdc7d28648028a7392d28d49be60827bfc49d4454d8f2"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/30m/LTCUSDT-30m-2022-04.zip": {
    "bars": 1440,
    "recovered": 96,
    "sequence": "8b22952c4ca9561e950a310644f35fd6347539bea42967898acf7eaad65c23ce",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/30m/LTCUSDT-30m-2022-04.zip": "65c25c4959bf1f74971bbd3d16b36790f2b18db4196b42ed640140378dcc249e",
      "data/futures/um/daily/klines/LTCUSDT/30m/LTCUSDT-30m-2022-04-01.zip": "8172447851573b1a7968c38da59ea4d883d66bc71797218f61f6540597f6e1ea",
      "data/futures/um/daily/klines/LTCUSDT/30m/LTCUSDT-30m-2022-04-02.zip": "95f465373e083be52733ae92f943610e7e0d59cfbb54baa18e504aa61fff00e3"
    }
  }
});
export const LTC_30M_KEYS=Object.freeze(Object.keys(ltc30mApproved));
// Two exact TRX 30m proofs from diagnostic 47645093516.
const trx30mApproved=Object.freeze({
  "data/futures/um/monthly/klines/TRXUSDT/30m/TRXUSDT-30m-2022-02.zip": {
    "bars": 1344,
    "recovered": 144,
    "sequence": "2526cdb0405c4aa83145f38e1e44898ec979a535516b9365de0680be75fbd447",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/30m/TRXUSDT-30m-2022-02.zip": "e665116d57cdf892f69ddfa281b8dd71328f6d0aca91a734ca04c9ad07054695",
      "data/futures/um/daily/klines/TRXUSDT/30m/TRXUSDT-30m-2022-02-26.zip": "741ff0051aa3190b44aecad8909a5fe1ace113952e72b659bf4d89f487c4474d",
      "data/futures/um/daily/klines/TRXUSDT/30m/TRXUSDT-30m-2022-02-27.zip": "e659592775e0210a87143695a74cbc3101d665386a1b196c6c33fb94685c7e8b",
      "data/futures/um/daily/klines/TRXUSDT/30m/TRXUSDT-30m-2022-02-28.zip": "4c4549db94517e22f2d7073785e5f275911f411bf7e7a84acbd73d64f17d6566"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/30m/TRXUSDT-30m-2022-04.zip": {
    "bars": 1440,
    "recovered": 96,
    "sequence": "b09128e39e012295810abc6329ffa60a33751b1dbf9780ec2c84b11370a80d52",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/30m/TRXUSDT-30m-2022-04.zip": "766a94db00b9c83e648f2c63cbf2e8d9f23309d94ea2607758ccb56bb51a2a85",
      "data/futures/um/daily/klines/TRXUSDT/30m/TRXUSDT-30m-2022-04-01.zip": "ccfafd8c97733fd839c2deea72aa0a83e976796584a756ca83b59f9083fa89f7",
      "data/futures/um/daily/klines/TRXUSDT/30m/TRXUSDT-30m-2022-04-02.zip": "8805a9c877f68c53fe171dc5161c4361a11c7b7afb0793cf16b7420e4777d207"
    }
  }
});
export const TRX_30M_KEYS=Object.freeze(Object.keys(trx30mApproved));
// Final four exact official proofs, diagnostic 47694005244.
const final15mApproved=Object.freeze({
  "data/futures/um/monthly/klines/LTCUSDT/15m/LTCUSDT-15m-2022-02.zip": {
    "bars": 2688,
    "recovered": 288,
    "sequence": "66a5f68892a99ac6e36b3f30326d5738ab43a443d03ab160bc7b2295e797f15e",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/15m/LTCUSDT-15m-2022-02.zip": "c957a1bba92640f61376c6bddc58115fb9c7046efba9f0633dbbcd466e4e8dbb",
      "data/futures/um/daily/klines/LTCUSDT/15m/LTCUSDT-15m-2022-02-26.zip": "50e1378ede8e6a2220c0a87195f7590f6105436bba85ef49f652964ce334671c",
      "data/futures/um/daily/klines/LTCUSDT/15m/LTCUSDT-15m-2022-02-27.zip": "e1560a7c490c8b4f0d2796722eaf168ed876a41199a8151adde505c430c80aa2",
      "data/futures/um/daily/klines/LTCUSDT/15m/LTCUSDT-15m-2022-02-28.zip": "5fdab0a1400aba7f29f534966272e8790868e27c94faa5656146c2890cc1508f"
    }
  },
  "data/futures/um/monthly/klines/LTCUSDT/15m/LTCUSDT-15m-2022-04.zip": {
    "bars": 2880,
    "recovered": 192,
    "sequence": "ed6dc493b8e0513021dbfad90f41646bffb5d52c39654b2d07e2a45dc15a5376",
    "sources": {
      "data/futures/um/monthly/klines/LTCUSDT/15m/LTCUSDT-15m-2022-04.zip": "cddd7ca171347d184f4427eccdb51d273a7957d1f55d93269653d91e4861780f",
      "data/futures/um/daily/klines/LTCUSDT/15m/LTCUSDT-15m-2022-04-01.zip": "c8cc00364ea40d19922069d0433773311adf575b7fd37d23720e6f46c2d27f5a",
      "data/futures/um/daily/klines/LTCUSDT/15m/LTCUSDT-15m-2022-04-02.zip": "b7c9a86a3c5260464e51c813664733267c8983a6c7538a0e70fc7d4e390aef99"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/15m/TRXUSDT-15m-2022-02.zip": {
    "bars": 2688,
    "recovered": 288,
    "sequence": "047710ee142a3c51ec2414f24bda67dd0380b758b7df994b6c11152f1d1cb40f",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/15m/TRXUSDT-15m-2022-02.zip": "a207b656f56a04a28a4fae4c9c37c862a60927670c486081469f3a934a18145a",
      "data/futures/um/daily/klines/TRXUSDT/15m/TRXUSDT-15m-2022-02-26.zip": "dddf25961ab89b6f3f50eeefc746ff4709833fedfc2f6fc8981f27b3d127d0cf",
      "data/futures/um/daily/klines/TRXUSDT/15m/TRXUSDT-15m-2022-02-27.zip": "a2b8b5217cbf18fa6392c3acedb5ac1bdf1f3c4d7002e9c0eb8ba3440bb7720a",
      "data/futures/um/daily/klines/TRXUSDT/15m/TRXUSDT-15m-2022-02-28.zip": "c2ab0cfb8b9ab050ee7e4ef44cd654d441f3fd27fc20c5b79a53aada445955e0"
    }
  },
  "data/futures/um/monthly/klines/TRXUSDT/15m/TRXUSDT-15m-2022-04.zip": {
    "bars": 2880,
    "recovered": 192,
    "sequence": "028bbaa02fa8d167591fcbfe517f10629eea2288aba4eeb6d5db42902715f565",
    "sources": {
      "data/futures/um/monthly/klines/TRXUSDT/15m/TRXUSDT-15m-2022-04.zip": "8c11b0b35efbdc581ef2b63ee411ac47f6c07343e036c489d11c9220024959cf",
      "data/futures/um/daily/klines/TRXUSDT/15m/TRXUSDT-15m-2022-04-01.zip": "40a7fb78a3862081941a188501bd18ceddc57bebf4974410de0d7b40d6e23b2e",
      "data/futures/um/daily/klines/TRXUSDT/15m/TRXUSDT-15m-2022-04-02.zip": "84081853e4dbaf33700a6060176761ef22e206c9a03e60b852d8fe990ec033c1"
    }
  }
});
export const FINAL_15M_KEYS=Object.freeze(Object.keys(final15mApproved));
export const DEC04_KEYS=Object.freeze([...Object.keys(dec04Approved),...LTC_4H_KEYS,...DEC05_KEYS,...TRX_1H_KEYS,...LTC_30M_KEYS,...TRX_30M_KEYS,...FINAL_15M_KEYS]);
export const DEC04_MERGE_VERSION='CJ_BINANCE_DEC04_COMPOSITE_V1',DEC04_INTEGRATION_VERSION='CJ_BINANCE_DEC04_COMPOSITE_INTEGRATION_V1';
export function dec04ArchiveProof(j){
 const p=dec04Approved[j?.key]??ltc4hApproved[j?.key]??dec05Approved[j?.key]??trx1hApproved[j?.key]??ltc30mApproved[j?.key]??trx30mApproved[j?.key]??final15mApproved[j?.key];if(!p)return null;
 const match=j.key.match(/^data\/futures\/um\/monthly\/klines\/(LTCUSDT|TRXUSDT)\/(1d|4h|1h|30m|15m)\/\1-\2-(2022-(?:02|04))\.zip$/);
 if(!match||j.symbol!==match[1]||j.timeframe!==match[2])throw Error('DEC04_TARGET_SCOPE');
 const start=Date.parse(match[3]+'-01T00:00:00Z'),end=start+p.bars*({'1d':86400000,'4h':14400000,'1h':3600000,'30m':1800000,'15m':900000}[match[2]]);
 if(j.startMs!==start||j.endMs!==end||j.archiveStart!==start||j.archiveEnd!==end||j.bars!==p.bars)throw Error('DEC04_TARGET_SCOPE');
 return p;
}
export function repairProtocol(j){return j.symbol==='XRPUSDT'?EXPANSION_PROTOCOL:['LTCUSDT','TRXUSDT'].includes(j.symbol)?COHORT3_PROTOCOL:PROTOCOL;}
export function requireRepairProof(j,sources,merged){
 requireXrpProof(j,sources,merged);
 const p=dec04ArchiveProof(j);if(!p)return;
 const expected=Object.entries(p.sources);
 if(sources.length!==expected.length||merged.rows.length!==p.bars||merged.recoveredBars!==p.recovered||merged.sequenceSha256!==p.sequence||!expected.every(([key,digest])=>sources.some(s=>s.key===key&&s.sha256===digest)))throw Error('DEC04_APPROVED_PROOF_CHANGED');
}
