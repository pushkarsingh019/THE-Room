// Where we look at the room from, shared by the browser, the server and art/craft.py: what stands or hangs in the room
// is placed in metres, and the painted room has to lie exactly behind it.
/** room units in a metre, on the wall */
export const UNITS = 560;
/** the height of the eye in room units, and in metres from the floor */
export const EYE_Y = 430;
export const EYE_Z = 1.274;
/** metres from the eye to the wall */
export const EYE_D = 2.6;
/** what the pictures cover, in room units: left, right, top, bottom */
export const VIEW = [-600, 2200, -500, 1300] as const;
/** half the room's width in metres, and the side windows: from and to along the wall, from and to in height */
export const HALF_W = 1.32;
export const SIDE_WINDOW = [-1.62, -0.17, 0.9, 2.24] as const;
/** the height of the table, in metres */
export const TABLE_Z = 0.74;
