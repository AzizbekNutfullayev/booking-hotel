// Thrown by a store when saving would put two live reservations on the same room and night.
// The list store checks under its own lock; PostgreSQL refuses through its exclusion constraint.
export class OverlapRejected extends Error {
  constructor() {
    super("The room is already taken for one of these nights");
    this.name = "OverlapRejected";
  }
}
