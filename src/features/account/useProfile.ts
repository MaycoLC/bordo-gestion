import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { useAuth } from '@/features/auth/AuthProvider';

export interface MyProfile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  avatar_path: string | null;
  default_organization_id: string | null;
  last_seen_at: string | null;
  is_platform_admin: boolean;
}

export function useProfile() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['my-profile', user?.id],
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.rpc('get_my_profile')) as MyProfile[];
      return rows[0] ?? null;
    },
  });
}
