"use strict";
window.MESTO_CONFIG = {
    router: true,
    api: {
        zones: false, marks: false, spots: true, auth: true, owner: true, listings: true, bookings: true,
        contracts: !document.currentScript?.hasAttribute('data-disable-contract-email')
    }
};
