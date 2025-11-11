import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase as rawSupabase } from "@/integrations/supabase/client";
const supabase = rawSupabase as any;
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building2, Calendar, Car, CheckCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import Header from "@/components/Header";
import BookingsTab from "@/components/admin/BookingsTab";

interface AttendantStats {
  centreName: string;
  totalSlots: number;
  availableSlots: number;
  occupiedSlots: number;
  activeBookings: number;
  todayCheckIns: number;
}

export default function Attendant() {
  const navigate = useNavigate();
  const { hasRole, isAuthenticated, loading: authLoading, user } = useAuth();
  const [statsLoading, setStatsLoading] = useState(true);
  const [centreId, setCentreId] = useState<string | null>(null);
  const [stats, setStats] = useState<AttendantStats>({
    centreName: "",
    totalSlots: 0,
    availableSlots: 0,
    occupiedSlots: 0,
    activeBookings: 0,
    todayCheckIns: 0,
  });

  useEffect(() => {
    if (!authLoading) {
      checkAttendantStatus();
    }
  }, [isAuthenticated, hasRole, authLoading]);

  useEffect(() => {
    if (!centreId) return;

    // Fetch initial stats
    const centreName = stats.centreName;
    if (centreName) {
      fetchStats(centreId, centreName);
    }

    // Set up real-time subscriptions for bookings and parking slots
    const channel = supabase
      .channel('attendant-dashboard-updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bookings'
        },
        (payload) => {
          console.log('Booking changed:', payload);
          // Re-fetch stats when bookings change
          const currentCentreName = stats.centreName;
          if (currentCentreName) {
            fetchStats(centreId, currentCentreName);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'parking_slots'
        },
        (payload) => {
          console.log('Parking slot changed:', payload);
          // Re-fetch stats when slots change
          const currentCentreName = stats.centreName;
          if (currentCentreName) {
            fetchStats(centreId, currentCentreName);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [centreId]);

  const checkAttendantStatus = async () => {
    try {
      if (!isAuthenticated) {
        navigate("/auth");
        return;
      }

      if (!hasRole('attendant')) {
        toast.error("Access denied. Attendant privileges required.");
        navigate("/dashboard");
        return;
      }

      // Get attendant's assigned centre
      const { data: attendantData, error: attendantError } = await supabase
        .from("parking_centre_attendants")
        .select("centre_id, parking_centres(name)")
        .eq("user_id", user?.id)
        .maybeSingle();

      if (attendantError) {
        console.error('Error fetching attendant assignment:', attendantError);
      }

      if (!attendantData) {
        // Attempt self-heal: assign attendant via backend function, then retry fetch
        try {
          const { data: invokeData, error: invokeError } = await supabase.functions.invoke('assign-attendant-role', {
            body: { email: user?.email, userId: user?.id },
          });
          if (invokeError) {
            console.error('Failed to invoke assign-attendant-role:', invokeError);
          } else {
            console.log('assign-attendant-role response:', invokeData);
          }
        } catch (e) {
          console.error('Error invoking assign-attendant-role:', e);
        }

        const { data: retryData } = await supabase
          .from("parking_centre_attendants")
          .select("centre_id, parking_centres(name)")
          .eq("user_id", user?.id)
          .maybeSingle();

        if (!retryData) {
          toast.error("No parking centre assigned to your account");
          navigate("/dashboard");
          return;
        }

        setCentreId(retryData.centre_id);
        setStatsLoading(false);
        fetchStats(retryData.centre_id, retryData.parking_centres.name);
        return;
      }

      setCentreId(attendantData.centre_id);
      setStatsLoading(false);
      fetchStats(attendantData.centre_id, attendantData.parking_centres.name);
    } catch (error) {
      console.error("Error checking attendant status:", error);
      navigate("/dashboard");
      setStatsLoading(false);
    }
  };

  const fetchStats = async (centreId: string, centreName: string) => {
    try {
      // Get parking zones for this centre
      const { data: zones } = await supabase
        .from("parking_zones")
        .select("id")
        .eq("centre_id", centreId);

      const zoneIds = zones?.map(z => z.id) || [];

      // Fetch slots
      const { data: slotsData, count: slotsCount } = await supabase
        .from("parking_slots")
        .select("id, status", { count: "exact" })
        .in("zone_id", zoneIds);

      const slotIds = slotsData?.map(s => s.id) || [];

      // Fetch bookings
      const { data: bookings } = await supabase
        .from("bookings")
        .select("id, status, created_at, actual_start")
        .in("slot_id", slotIds);

      const availableSlots = slotsData?.filter(s => s.status === "available").length || 0;
      const occupiedSlots = slotsData?.filter(s => s.status === "occupied").length || 0;
      const activeBookings = bookings?.filter(b => b.status === "active").length || 0;
      
      // Calculate today's check-ins
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayCheckIns = bookings?.filter(b => 
        b.actual_start && new Date(b.actual_start) >= today
      ).length || 0;

      setStats({
        centreName,
        totalSlots: slotsCount || 0,
        availableSlots,
        occupiedSlots,
        activeBookings,
        todayCheckIns,
      });
    } catch (error) {
      console.error("Error fetching stats:", error);
      toast.error("Failed to load statistics");
    }
  };

  if (authLoading || statsLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <div className="flex items-center justify-center h-[calc(100vh-4rem)]">
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !hasRole('attendant') || !centreId) return null;

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container mx-auto px-4 pt-24 pb-8">
        <div className="mb-8">
          <h1 className="text-4xl font-bold mb-2">Attendant Dashboard</h1>
          <p className="text-muted-foreground">{stats.centreName}</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Parking Slots</CardTitle>
              <Car className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.totalSlots}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Available Slots</CardTitle>
              <CheckCircle className="h-4 w-4 text-green-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-green-600">{stats.availableSlots}</div>
              <p className="text-xs text-muted-foreground">Ready for booking</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Occupied Slots</CardTitle>
              <XCircle className="h-4 w-4 text-red-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600">{stats.occupiedSlots}</div>
              <p className="text-xs text-muted-foreground">Currently in use</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Active Bookings</CardTitle>
              <Calendar className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.activeBookings}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Today's Check-ins</CardTitle>
              <Building2 className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.todayCheckIns}</div>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="bookings" className="space-y-4">
          <TabsList>
            <TabsTrigger value="bookings">Manage Bookings</TabsTrigger>
          </TabsList>

          <TabsContent value="bookings">
            <BookingsTab centreId={centreId} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
