/** Owns exactly one UI session. Cancellation detaches before invoking cleanup,
 * so even a throwing adapter or late permission cannot revive the old UI. */
export class SessionOwner<T extends {stop():void}> {
 private current:T|null=null;
 get session(){return this.current;}
 attach(session:T){if(this.current)return false;this.current=session;return true;}
 owns(session:T){return this.current===session;}
 stop(){const session=this.current;this.current=null;if(session){try{session.stop();}catch{/* best effort; adapters independently release resources */}}}
}
