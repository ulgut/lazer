export const MAX_BOTS_PER_TEAM=8;
export const MAX_ACTORS=8+MAX_BOTS_PER_TEAM*2;
export const playerOffset=id=>5+id*10;
export const isActive=(state,id)=>state[playerOffset(id)+9]===1;
export function rankedPlayers(state) {
  return Array.from({length:state[4]},(_,id)=>{
    const p=playerOffset(id);
    return {id,team:state[p+5],kills:state[p+7],deaths:state[p+8]};
  }).filter(p=>isActive(state,p.id)).sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths||a.id-b.id);
}
