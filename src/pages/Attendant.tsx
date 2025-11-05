import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase as rawSupabase } from "@/integrations/supabase/client";
const supabase = rawSupabase as any;
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Building2, Calendar, Car, MapPin, CheckCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import Header from "@/components/Header";

interface AttendantStats {
  centreName: string;
  totalSlots: number;
  availableSlots: number;
  occupiedSlots: number;
  activeBookings: number;
}

interface Booking {
  id: string;
  booking_start: string;
  booking_end: string;
  status: string;
  slot_id: string;
  parking_slots: {
    slot_number: string;
    vehicle_type: string;
  };
  vehicles: {
    vehicle_number: string;
    vehicle_type: string;
  };
  profiles: {
    full_name: string;
    phone: string;
  };
}

interface ParkingSlot {
  id: string;
  slot_number: string;
  status: string;
  vehicle_type: string;
  zone_id: string;
  parking_zones: {
    zone_name: string;
    floor_number: number;
  };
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
  });
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [slots, setSlots] = useState<ParkingSlot[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);

  useEffect(() => {
    if (!authLoading) {
      checkAttendantStatus();
    }
  }, [isAuthenticated, hasRole, authLoading]);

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
        .single();

      if (attendantError || !attendantData) {
        toast.error("No parking centre assigned to your account");
        navigate("/dashboard");
        return;
      }

      setCentreId(attendantData.centre_id);
      setStatsLoading(false);
      fetchStats(attendantData.centre_id, attendantData.parking_centres.name);
      fetchBookings(attendantData.centre_id);
      fetchSlots(attendantData.centre_id);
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
      const availableSlots = slotsData?.filter(s => s.status === "available").length || 0;
      const occupiedSlots = slotsData?.filter(s => s.status === "occupied").length || 0;

      // Fetch bookings
      const { data: bookingsData } = await supabase
        .from("bookings")
        .select("id, status")
        .in("slot_id", slotIds);

      const activeBookings = bookingsData?.filter(b => b.status === "active").length || 0;

      setStats({
        centreName,
        totalSlots: slotsCount || 0,
        availableSlots,
        occupiedSlots,
        activeBookings,
      });
    } catch (error) {
      console.error("Error fetching stats:", error);
      toast.error("Failed to load statistics");
    }
  };

  const fetchBookings = async (centreId: string) => {
    setLoadingBookings(true);
    try {
      const { data: zones } = await supabase
        .from("parking_zones")
        .select("id")
        .eq("centre_id", centreId);

      const zoneIds = zones?.map(z => z.id) || [];

      const { data: slotsData } = await supabase
        .from("parking_slots")
        .select("id")
        .in("zone_id", zoneIds);

      const slotIds = slotsData?.map(s => s.id) || [];

      const { data, error } = await supabase
        .from("bookings")
        .select(`
          *,
          parking_slots(slot_number, vehicle_type),
          vehicles(vehicle_number, vehicle_type),
          profiles(full_name, phone)
        `)
        .in("slot_id", slotIds)
        .order("booking_start", { ascending: false });

      if (error) throw error;
      setBookings(data || []);
    } catch (error) {
      console.error("Error fetching bookings:", error);
      toast.error("Failed to load bookings");
    } finally {
      setLoadingBookings(false);
    }
  };

  const fetchSlots = async (centreId: string) => {
    setLoadingSlots(true);
    try {
      const { data: zones } = await supabase
        .from("parking_zones")
        .select("id")
        .eq("centre_id", centreId);

      const zoneIds = zones?.map(z => z.id) || [];

      const { data, error } = await supabase
        .from("parking_slots")
        .select(`
          *,
          parking_zones(zone_name, floor_number)
        `)
        .in("zone_id", zoneIds)
        .order("slot_number");

      if (error) throw error;
      setSlots(data || []);
    } catch (error) {
      console.error("Error fetching slots:", error);
      toast.error("Failed to load slots");
    } finally {
      setLoadingSlots(false);
    }
  };

  const updateSlotStatus = async (slotId: string, newStatus: string) => {
    try {
      const { error } = await supabase
        .from("parking_slots")
        .update({ status: newStatus })
        .eq("id", slotId);

      if (error) throw error;
      
      toast.success(`Slot status updated to ${newStatus}`);
      if (centreId) {
        fetchSlots(centreId);
        fetchStats(centreId, stats.centreName);
      }
    } catch (error) {
      console.error("Error updating slot:", error);
      toast.error("Failed to update slot status");
    }
  };

  const updateBookingStatus = async (bookingId: string, newStatus: string) => {
    try {
      const { error } = await supabase
        .from("bookings")
        .update({ status: newStatus })
        .eq("id", bookingId);

      if (error) throw error;
      
      toast.success(`Booking status updated to ${newStatus}`);
      if (centreId) {
        fetchBookings(centreId);
        fetchStats(centreId, stats.centreName);
      }
    } catch (error) {
      console.error("Error updating booking:", error);
      toast.error("Failed to update booking status");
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
          <p className="text-muted-foreground flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            {stats.centreName}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Slots</CardTitle>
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Occupied Slots</CardTitle>
              <XCircle className="h-4 w-4 text-red-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600">{stats.occupiedSlots}</div>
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
        </div>

        <Tabs defaultValue="bookings" className="space-y-4">
          <TabsList>
            <TabsTrigger value="bookings">Manage Bookings</TabsTrigger>
            <TabsTrigger value="slots">Manage Slots</TabsTrigger>
          </TabsList>

          <TabsContent value="bookings">
            <Card>
              <CardHeader>
                <CardTitle>Bookings Management</CardTitle>
                <CardDescription>View and manage all bookings for your parking centre</CardDescription>
              </CardHeader>
              <CardContent>
                {loadingBookings ? (
                  <div className="text-center py-8 text-muted-foreground">Loading bookings...</div>
                ) : bookings.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">No bookings found</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Slot</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Vehicle</TableHead>
                        <TableHead>Phone</TableHead>
                        <TableHead>Start Time</TableHead>
                        <TableHead>End Time</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {bookings.map((booking) => (
                        <TableRow key={booking.id}>
                          <TableCell className="font-medium">{booking.parking_slots?.slot_number}</TableCell>
                          <TableCell>{booking.profiles?.full_name}</TableCell>
                          <TableCell>{booking.vehicles?.vehicle_number}</TableCell>
                          <TableCell>{booking.profiles?.phone || "-"}</TableCell>
                          <TableCell>{new Date(booking.booking_start).toLocaleString()}</TableCell>
                          <TableCell>{new Date(booking.booking_end).toLocaleString()}</TableCell>
                          <TableCell>
                            <Badge variant={
                              booking.status === "active" ? "default" :
                              booking.status === "completed" ? "secondary" :
                              booking.status === "cancelled" ? "destructive" : "outline"
                            }>
                              {booking.status}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {booking.status === "active" && (
                              <Button 
                                size="sm" 
                                onClick={() => updateBookingStatus(booking.id, "completed")}
                              >
                                Complete
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="slots">
            <Card>
              <CardHeader>
                <CardTitle>Slots Management</CardTitle>
                <CardDescription>View and update parking slot availability</CardDescription>
              </CardHeader>
              <CardContent>
                {loadingSlots ? (
                  <div className="text-center py-8 text-muted-foreground">Loading slots...</div>
                ) : slots.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">No slots found</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Slot Number</TableHead>
                        <TableHead>Zone</TableHead>
                        <TableHead>Floor</TableHead>
                        <TableHead>Vehicle Type</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {slots.map((slot) => (
                        <TableRow key={slot.id}>
                          <TableCell className="font-medium">{slot.slot_number}</TableCell>
                          <TableCell>{slot.parking_zones?.zone_name}</TableCell>
                          <TableCell>Floor {slot.parking_zones?.floor_number || "-"}</TableCell>
                          <TableCell>{slot.vehicle_type}</TableCell>
                          <TableCell>
                            <Badge variant={
                              slot.status === "available" ? "default" :
                              slot.status === "occupied" ? "destructive" :
                              slot.status === "maintenance" ? "secondary" : "outline"
                            }>
                              {slot.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="space-x-2">
                            {slot.status !== "available" && (
                              <Button 
                                size="sm" 
                                variant="outline"
                                onClick={() => updateSlotStatus(slot.id, "available")}
                              >
                                Mark Available
                              </Button>
                            )}
                            {slot.status !== "occupied" && (
                              <Button 
                                size="sm"
                                variant="outline"
                                onClick={() => updateSlotStatus(slot.id, "occupied")}
                              >
                                Mark Occupied
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
