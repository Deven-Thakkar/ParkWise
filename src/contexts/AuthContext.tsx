import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase as rawSupabase } from '@/integrations/supabase/client';
const supabase = rawSupabase as any;

export type UserRole = 'admin' | 'manager' | 'attendant' | 'staff' | 'user';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  username?: string;
  phone?: string;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  roles: UserRole[];
  loading: boolean;
  signUp: (email: string, password: string, fullName: string, phone?: string) => Promise<{ error: any }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
  hasRole: (role: UserRole) => boolean;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<UserRole[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        
        // Fetch profile and roles when user logs in
        if (session?.user) {
          setTimeout(() => {
            fetchUserData(session.user.id);
          }, 0);
        } else {
          setProfile(null);
          setRoles([]);
        }
      }
    );

    // Check for existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchUserData(session.user.id);
      } else {
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchUserData = async (userId: string) => {
    try {
      // Fetch profile
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (profileError) throw profileError;
      setProfile(profileData);

      // Fetch roles
      const { data: rolesData, error: rolesError } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId);

      if (rolesError) throw rolesError;
      setRoles(rolesData?.map(r => r.role as UserRole) || []);
    } catch (error) {
      console.error('Error fetching user data:', error);
    } finally {
      setLoading(false);
    }
  };

  const signUp = async (email: string, password: string, fullName: string, phone?: string) => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
          data: {
            full_name: fullName,
            phone: phone,
          },
        },
      });

      // Check if this is a manager or attendant email and assign role
      if (!error && data.user) {
        const managerPattern = /^manager#(.+)@gmail\.com$/;
        const attendantPattern = /^attendant#(.+)@gmail\.com$/;
        const managerMatch = email.match(managerPattern);
        const attendantMatch = email.match(attendantPattern);
        
        if (managerMatch) {
          const centreName = managerMatch[1].replace(/-/g, ' ');
          
          try {
            // Find parking centre by name
            const { data: centres } = await supabase
              .from('parking_centres')
              .select('id, name')
              .ilike('name', `%${centreName}%`)
              .limit(1);
            
            if (centres && centres.length > 0) {
              const centreId = centres[0].id;
              const userId = data.user.id;
              
              // Assign manager role
              await supabase
                .from('user_roles')
                .insert({ user_id: userId, role: 'manager' });
              
              // Assign to parking centre
              await supabase
                .from('parking_centre_managers')
                .insert({ user_id: userId, centre_id: centreId });
              
              console.log(`Manager role assigned for ${centres[0].name}`);
            }
          } catch (managerError) {
            console.error('Error assigning manager role:', managerError);
          }
        } else if (attendantMatch) {
          const centreName = attendantMatch[1].replace(/-/g, ' ');
          
          try {
            console.log('Looking for centre with name:', centreName);
            // Find parking centre by name
            const { data: centres, error: centreError } = await supabase
              .from('parking_centres')
              .select('id, name')
              .ilike('name', `%${centreName}%`)
              .limit(1);
            
            console.log('Found centres:', centres, 'Error:', centreError);
            
            if (centres && centres.length > 0) {
              const centreId = centres[0].id;
              const userId = data.user.id;
              
              // Assign attendant role
              const { error: roleError } = await supabase
                .from('user_roles')
                .insert({ user_id: userId, role: 'attendant' });
              
              if (roleError) {
                console.error('Error assigning attendant role:', roleError);
              }
              
              // Assign to parking centre
              const { error: assignError } = await supabase
                .from('parking_centre_attendants')
                .insert({ user_id: userId, centre_id: centreId });
              
              if (assignError) {
                console.error('Error assigning attendant to centre:', assignError);
              } else {
                console.log(`Attendant role assigned for ${centres[0].name}`);
              }
            } else {
              console.error(`No parking centre found matching: ${centreName}`);
            }
          } catch (attendantError) {
            console.error('Error assigning attendant role:', attendantError);
          }
        }
      }

      return { error };
    } catch (error) {
      return { error };
    }
  };

  const signIn = async (email: string, password: string) => {
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      return { error };
    } catch (error) {
      return { error };
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setProfile(null);
    setRoles([]);
  };

  const hasRole = (role: UserRole) => {
    return roles.includes(role);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        session,
        roles,
        loading,
        signUp,
        signIn,
        signOut,
        hasRole,
        isAuthenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
