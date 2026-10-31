/** Display identity belongs to the network, never to the transport vendor. */
export function channelBrand(
  session?: { provider?: string | null; social_platform?: string | null } | null,
) {
  switch (session?.provider) {
    case "waha":
    case "meta_cloud":
    case "zernio":
    case "datafy":
    case "wacalls":
      return "whatsapp";
    case "zernio_social":
      if (session.social_platform === "instagram") return "instagram";
      if (session.social_platform === "facebook") return "messenger";
      return "unknown";
    // Nautilus: o chat do site.
    case "site":
      return "site";
    case "email":
      return "email";
    // Nautilus: o Instagram por conexão direta.
    case "instagram":
      return "instagram";
    default:
      return "unknown";
  }
}
