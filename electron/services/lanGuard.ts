import net from 'node:net';

const localNetworks = new net.BlockList();
localNetworks.addSubnet('127.0.0.0', 8, 'ipv4');
localNetworks.addSubnet('10.0.0.0', 8, 'ipv4');
localNetworks.addSubnet('172.16.0.0', 12, 'ipv4');
localNetworks.addSubnet('192.168.0.0', 16, 'ipv4');
localNetworks.addSubnet('169.254.0.0', 16, 'ipv4');
// Tailscale gibi kişisel VPN'lerin kullandığı CGNAT aralığı
localNetworks.addSubnet('100.64.0.0', 10, 'ipv4');
localNetworks.addAddress('::1', 'ipv6');
localNetworks.addSubnet('fc00::', 7, 'ipv6');
localNetworks.addSubnet('fe80::', 10, 'ipv6');

export function isLocalNetworkAddress(address: string): boolean {
  const clean = address.replace(/^::ffff:/i, '').split('%')[0];
  const family = net.isIP(clean);
  if (family === 0) return false;
  return localNetworks.check(clean, family === 4 ? 'ipv4' : 'ipv6');
}
