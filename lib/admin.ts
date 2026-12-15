import { createClient } from './supabase/server';
export async function getAdminContext(){
 const supabase=await createClient();
 const {data:{user},error}=await supabase.auth.getUser();
 if(error||!user)return {supabase,user:null,isAdmin:false,aal2:false};
 const [{data:profile},{data:assurance}]=await Promise.all([
  supabase.from('profiles').select('role').eq('id',user.id).maybeSingle(),
  supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
 ]);
 return {supabase,user,isAdmin:profile?.role==='admin',aal2:assurance?.currentLevel==='aal2'};
}
