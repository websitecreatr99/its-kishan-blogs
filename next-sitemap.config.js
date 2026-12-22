const siteMetadata = require("./src/utils/siteMetaData");


module.exports = {
    siteUrl: siteMetadata.siteUrl,
    generateRobotsTxt: true,
    // Blog Studio is a private, local-only tool
    exclude: ["/studio", "/studio/*"],
    robotsTxtOptions: {
      policies: [{ userAgent: "*", allow: "/", disallow: ["/studio", "/api/"] }],
    },
  }
