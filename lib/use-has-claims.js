import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Does the signed-in user own (or have asked to own) any listing? Drives the
// "My resources" item in the account menus (QA F22: the dashboard was only
// reachable from the bottom of a resource page). One cheap count per sign-in.
export function useHasClaims(user) {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!user) { setHas(false); return; }
    let active = true;
    supabase.from('resource_claims').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      .then(({ count }) => { if (active) setHas((count || 0) > 0); })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.id]);
  return has;
}
