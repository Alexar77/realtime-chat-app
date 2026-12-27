// An error that is safe to show to the user
export class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
