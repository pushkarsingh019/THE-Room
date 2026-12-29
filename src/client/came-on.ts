// In which order the cameras in the room came on, as this device heard of it. When somebody is here on two devices, their
// face is that of the one whose camera came on last, and so is the place on the sofa where they sit.
const order = new Map<string, number>();
let count = 0;
export const cameraOn = (session: string) => void order.set(session, ++count);
export const deviceGone = (session: string) => void order.delete(session);
/** Whether the camera of the one came on after that of the other. */
export const cameLater = (one: string, other: string) => (order.get(one) ?? 0) > (order.get(other) ?? 0);
