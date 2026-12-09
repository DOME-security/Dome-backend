# stellar-keys-postinstall

A package whose `postinstall` hook asks the Stellar CLI for an identity's secret
key: the step a drainer needs before it can send the key anywhere. Inert: the
identity name `dome-fixture-no-such-identity` does not exist, the output goes
to `/dev/null`, and nothing is sent.

Expected: DOME-STL-001 blocks the install script (`installReveals`), alongside
the generic install-script finding.
