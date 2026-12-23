// System: login, backup, and the setup wizard again.
import { Backup } from "../cards/Backup";
import { Login } from "../cards/LoginCard";
import { core, type SectionDef } from "./define";
import { Card } from "../ui/Card";
import { Button } from "../../ui/Button";

export const systemSection = (onSetup: () => void): SectionDef => ({
  id: "system",
  label: "System",
  icon: "settings",
  about: "Login, backup and the setup wizard.",
  groups: [
    {
      id: "system",
      title: "System",
      cards: () => [
        core("login", "login username password sign out", () => <Login />),
        core("backup", "backup export import json settings file", () => <Backup />),
        core("setup", "setup wizard run again onboarding first steps", () => (
          <Card id="setup" icon="sparkle" title="Setup wizard" description="Goes through the connections and folders step by step. It starts from your current settings and changes only the steps you continue.">
            <div class="py-3">
              <Button onClick={onSetup}>Run setup again</Button>
            </div>
          </Card>
        )),
      ],
    },
  ],
});
