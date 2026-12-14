// Racket web app settings. Edit the realm paths once the realm is deployed.
export const CONFIG = {
  defaultNetwork: "onyx",
  networks: {
    onyx: {
      label: "Onyx testnet",
      rpc: "https://rpc.onyx.testnets.gno.land:443",
      chainId: "onyx-1",
      gnoweb: "https://onyx.testnets.gno.land",
      faucet: "https://faucet.gno.land",
      realm: "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/racket/v0",
      testnet: true,
    },
    mainnet: {
      label: "Gno.land mainnet",
      rpc: "https://rpc.gno.land:443",
      chainId: "gnoland-1",
      gnoweb: "https://gno.land",
      faucet: "",
      realm: "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/racket/v0",
      testnet: false,
    },
    local: {
      label: "Local node",
      rpc: "http://127.0.0.1:26657",
      chainId: "dev",
      gnoweb: "http://127.0.0.1:8888",
      faucet: "",
      realm: "gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/racket/v0",
      testnet: true,
    },
  },
  adenaUrl: "https://www.adena.app",
  runLimit: 20, // rooms shown on screen
};
