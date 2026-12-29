// Cloudflare's part. Another host needs the same two secrets and its own few lines around handle().
import {handle} from './service.js';

export default {
  fetch:(request,env)=>handle(request,{
    app:{id:env.GITHUB_APP_ID,key:env.GITHUB_APP_KEY},
    // One count for everybody, so nobody's address is used.
    free:async()=>(await env.BURST.limit({key:'reports'})).success,
  }),
};
