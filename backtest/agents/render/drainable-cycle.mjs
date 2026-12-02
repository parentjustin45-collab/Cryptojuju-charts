// Stop scheduling before closing the pool; wait for the active cycle once.
// Do not retry an uncertain transaction or swallow application errors.
export function createDrainableCycle(run,close){
 let active=null,stopping=false,stopPromise=null;
 function tick(){
  if(stopping)return Promise.resolve();
  if(active)return active;
  active=Promise.resolve().then(run).finally(()=>{active=null;});
  return active;
 }
 function stop(){
  if(stopPromise)return stopPromise;
  stopping=true;
  const pending=active;
  stopPromise=(async()=>{try{if(pending)await pending;}finally{await close();}})();
  return stopPromise;
 }
 return {tick,stop,isStopping:()=>stopping};
}
