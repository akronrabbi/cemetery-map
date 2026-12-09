/* Site configuration for the Anshe Sfard Cemetery map. */

export const CEMETERY = {
  name: "Anshe Sfard Cemetery",
  congregation: "Anshe Sfard - Revere Road Synagogue",
  address: "310 Swartz Rd, Akron, OH 44319, USA",
  lat: 41.02086,
  lng: -81.51538,
};

/** Plot inquiries go to the shul office. */
export const CEMETERY_EMAIL = "office@akronshul.com";

export const DATA_INDEX = "./data/index.json";

const coordinates = `${CEMETERY.lat},${CEMETERY.lng}`;
const embedBase = `https://maps.google.com/maps?q=${coordinates}&z=18`;
export const LOCATION_URLS = {
  map: `${embedBase}&output=embed`,
  satellite: `${embedBase}&t=k&output=embed`,
  open: `https://www.google.com/maps/search/?api=1&query=${coordinates}`,
  directions: `https://www.google.com/maps/dir/?api=1&destination=${coordinates}`,
};

export const ADMIN_API_BASE = 'https://br-spring-cherry-bewrfdmu-cemeteryapi.compute.c-9.us-east-2.aws.neon.tech';
