{
  description = "home.theor.net Astro website development environment";

  inputs.theor-project.url = "github:theoryzhenkov/repo.nix_project";

  outputs =
    { self, theor-project }:
    theor-project.lib.mkProject {
      inherit self;
      families = [
        "ts"
      ];
      shell = { pkgs, ... }: {
        packages = [
          pkgs.docker-client
          pkgs.jq
          pkgs.ripgrep
        ];
        env.ASTRO_TELEMETRY_DISABLED = "1";
        shellHook = ''
          export PATH="$FLAKE_ROOT/node_modules/.bin:$PATH"
        '';
      };
    };
}
