/** Main narrator dispatch: the database resolves mechanics; prose is never a patch. */
export async function mainTurnRequest({body,actorId,admin}) {
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 const reply=(body,status=200)=>({body,status});
 if(!body||Array.isArray(body)||typeof body!=='object'||!uuid(body.campaign_id)||!uuid(actorId))return reply({error:'invalid_request'},400);
 const operations={READ:['campaign_id','operation'],PLAN:['campaign_id','operation'],ENROLL:['campaign_id','operation','expected_fingerprint'],TURN:['campaign_id','action','client_request_id','expected_turn']};
 const operation=body.operation??'TURN';
 if(typeof operation!=='string'||!Object.hasOwn(operations,operation)||Object.keys(body).length!==operations[operation].length||!operations[operation].every(k=>Object.hasOwn(body,k)))return reply({error:'invalid_request'},400);
 const scope={p_campaign:body.campaign_id.toLowerCase(),p_actor:actorId.toLowerCase()};
 let name,args;
 if(operation==='READ'){name='main_turn_read';args=scope;}
 else if(operation==='PLAN'){name='main_turn_migration_plan';args=scope;}
 else if(operation==='ENROLL'){
  if(typeof body.expected_fingerprint!=='string'||!/^[a-f0-9]{32}$/.test(body.expected_fingerprint))return reply({error:'invalid_request'},400);
  name='main_turn_enroll';args={...scope,p_expected_fingerprint:body.expected_fingerprint};
 }else{
  if(typeof body.action!=='string'||!body.action.trim()||body.action.length>2000||typeof body.client_request_id!=='string'||!body.client_request_id.trim()||body.client_request_id.length>120||!Number.isSafeInteger(body.expected_turn)||body.expected_turn<0)return reply({error:'invalid_request'},400);
  name='main_turn_commit';args={...scope,p_request:body.client_request_id,p_expected:body.expected_turn,p_action:body.action};
 }
 const {data,error}=await admin.rpc(name,args);
 if(error){const code=String(error.message||'');const status={main_turn_forbidden:403,main_turn_stale:409,main_turn_replay_conflict:409,
  main_turn_source_conflict:409,main_turn_choice_unavailable:422,main_turn_migration_ineligible:409}[code]||503;
  return reply({error:status===503?'main_turn_backend_unavailable':code},status);
 }
 return reply(data);
}
