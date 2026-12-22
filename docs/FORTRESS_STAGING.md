# Vigilance Fortress staging

Open [Fortress staging](https://docker.tailfec4f0.ts.net/) while connected to Tailscale. The workspace runs in `/home/docker/vigilance-siege` on VM101. Its Compose project, PostgreSQL data volume and HTTPS route are separate from the existing Vigilance deployment. VM100 continues to run Wazuh.

## First sign-in

1. On VM101, retrieve the one-time bootstrap invitation from the staging environment file in a private terminal.

   ```sh
   cd /home/docker/vigilance-siege
   sed -n 's/^SIEGE_BOOTSTRAP_TOKEN=//p' .env
   ```

2. At the staging URL, enter your name and paste the invitation into the **Invitation** field. The first member becomes the admin. The bootstrap invitation can be used once.
3. Open **Team & setup** and select the intended SSH endpoint from the Wazuh inventory. This starts polling for eligible detections. Review the Indexer status in the header.
4. In **Team & setup**, choose **Invite reviewer** to create a separate invitation for Izzat. Share it with Izzat through your usual private channel.

## Walk through the demo

An admin can add a labeled High or Critical fixture from **Team & setup**. The Critical fixture represents a High Wazuh alert with matching evidence of a subsequent successful login. A fixture uses synthetic records and occupies one of the four fortress slots.

Open the case, claim it, run **Investigate with AI**, review the cited draft and submit it. In a different signed-in session, the reviewer opens the **Review queue**, checks the evidence and either requests changes or approves the draft. Once approved, the reviewer can resolve the case and see it in **Case history**.

Nemotron assists with wording for synthetic cases. Backend rules choose the assessment and cited recommendation. Live cases stay on the offline playbook by default. The live alert-to-fortress flow still needs verification when an eligible Wazuh detection is available.

## Service checks

```sh
cd /home/docker/vigilance-siege
docker compose -f compose.siege.yaml ps
curl -fsS http://127.0.0.1:8181/api/siege/health
```

`no_endpoints` means a live endpoint still needs to be selected. `connected` means an Indexer poll completed. Either state can coexist with an empty active case list.

To stop the staging containers while preserving the staging database, use `docker compose -f compose.siege.yaml stop` from this directory. The legacy dashboard uses a separate Compose project.
