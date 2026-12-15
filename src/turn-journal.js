/** Keep only the unresolved command, scoped to its signed-in actor and campaign. */
export function createTurnJournal(storage){
 const key=(actor,campaign)=>`living-worlds:pending-turn:v1:${actor}:${campaign}`;
 const read=(actor,campaign)=>{
  const raw=storage.getItem(key(actor,campaign));if(!raw)return null;
  let value;try{value=JSON.parse(raw);}catch{throw Error('The saved pending turn cannot be read.');}
  if(value.campaign_id!==campaign||typeof value.action!=='string'||!value.action||typeof value.client_request_id!=='string'||!value.client_request_id||!Number.isSafeInteger(value.expected_turn)||value.expected_turn<0)throw Error('The saved pending turn cannot be read.');
  return value;
 };
 return{read,begin(actor,campaign,action,expected){
  const pending=read(actor,campaign);if(pending){if(pending.action!==action)throw Error('Retry the pending action before choosing another.');return pending;}
  const value={campaign_id:campaign,action,expected_turn:expected,client_request_id:crypto.randomUUID()};
  storage.setItem(key(actor,campaign),JSON.stringify(value));return value;
 },ack(actor,campaign,id){if(read(actor,campaign)?.client_request_id===id)storage.removeItem(key(actor,campaign));}};
}
export function turnChoiceMarkup(choices,escape){
 return choices.map(choice=>{const action=typeof choice==='string'?choice:choice.id,label=typeof choice==='string'?choice:choice.label;
 return `<button class="choice" type="button" data-choice="${escape(action)}">${escape(label)}</button>`;}).join('');
}
