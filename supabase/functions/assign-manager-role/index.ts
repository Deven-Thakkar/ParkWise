import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.76.1';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async (req) => {
  try {
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    
    const { record } = await req.json();
    
    // Check if email matches manager pattern
    const email = record.email;
    const managerPattern = /^manager#(.+)@gmail\.com$/;
    const match = email.match(managerPattern);
    
    if (!match) {
      return new Response(JSON.stringify({ message: 'Not a manager email' }), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }
    
    const centreName = match[1].replace(/-/g, ' ');
    
    // Find parking centre by name (case insensitive partial match)
    const { data: centres } = await supabase
      .from('parking_centres')
      .select('id, name')
      .ilike('name', `%${centreName}%`)
      .limit(1);
    
    if (!centres || centres.length === 0) {
      console.error(`No parking centre found for: ${centreName}`);
      return new Response(JSON.stringify({ error: 'Parking centre not found' }), {
        headers: { 'Content-Type': 'application/json' },
        status: 404,
      });
    }
    
    const centreId = centres[0].id;
    const userId = record.id;
    
    // Assign manager role
    await supabase
      .from('user_roles')
      .insert({ user_id: userId, role: 'manager' });
    
    // Assign to parking centre
    await supabase
      .from('parking_centre_managers')
      .insert({ user_id: userId, centre_id: centreId });
    
    console.log(`Manager role assigned to ${email} for ${centres[0].name}`);
    
    return new Response(JSON.stringify({ success: true, centre: centres[0].name }), {
      headers: { 'Content-Type': 'application/json' },
      status: 200,
    });
  } catch (error) {
    console.error('Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});
