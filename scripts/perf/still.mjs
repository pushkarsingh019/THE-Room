// Loaded into the room before it starts, while pictures are compared: its clock stands still, and with it the clouds.
// (The pages go by the room's clock and not by their own.)
const at = Date.parse("2030-06-21T12:00:00Z");
Date.now = () => at;
