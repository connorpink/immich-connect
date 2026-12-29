/** Stands in for `web-push`. The page hides notifications, so nothing ever asks for these. */
const unavailable = () => {
  throw new Error('The demo sends no notifications');
};
export const generateVAPIDKeys = unavailable;
export const generateRequestDetails = unavailable;
