import { test } from "node:test";
import assert from "node:assert/strict";
import { isInteractive } from "../src/interactive.ts";

test("nested shells and clients are interactive", () => {
  for (const c of ["ssh pve-01", "sudo -i", "sudo su -", "su - postgres", "mysql -u root", "bash", "python3", "/usr/bin/ssh -J jump host", "tail -f /var/log/syslog", "docker exec -it web sh", "kubectl exec -ti pod -- sh", "virsh console vm1", "journalctl -f", "watch df -h", "cat big.log | less"]) {
    assert.equal(isInteractive(c), true, c);
  }
});

test("ordinary commands are watched", () => {
  for (const c of ["apt upgrade -y", "rsync -a src/ dst/", "python3 backup.py", "bash deploy.sh", "docker build .", "sudo apt update", "tail -n 50 file", "make && ssh host", "ls -la; less notes.txt", "zfs scrub tank"]) {
    assert.equal(isInteractive(c), false, c);
  }
});
