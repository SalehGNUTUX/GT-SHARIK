// The global edition (npm run dist:global): the same app, with contact over the internet (iroh) packed in.
// The local edition (npm run dist) leaves iroh out entirely: it has nothing that could reach the internet.
// Its files are named apart, so the updater of the local edition never picks them.
'use strict';
const base = require('./package.json').build;
module.exports = {
  ...base,
  extraMetadata: { sharikEdition: 'global', description: 'شارك — GT-SHARIK, Global edition: family messenger and file sharing on the local network and over the internet' },
  linux: { ...base.linux, synopsis: 'شارك — family messenger, at home and over the internet',
    desktop: { entry: { ...base.linux.desktop.entry, Comment: 'Sharik (GT-SHARIK): messages, calls and files, at home and over the internet',
      'Comment[ar]': 'شارك (GT-SHARIK): رسائل ومكالمات وملفات، في البيت وعبر الإنترنت' } } },
  files: [...base.files.filter(f => !f.includes('@number0')), 'iroh.js',
    '!node_modules/@number0/iroh/{src,test,build.rs,Cargo.toml,*.ts,tsconfig.json,typedoc.json}',
    '!node_modules/@number0/iroh-*-musl/**'],
  asarUnpack: ['node_modules/@number0/**/*.node'],
  npmRebuild: false,
  directories: { ...base.directories, output: 'dist-global' },
  deb: { ...base.deb, artifactName: 'sharik-global_${version}_${arch}.${ext}' },
  rpm: { ...(base.rpm || {}), artifactName: 'sharik-global-${version}.${arch}.${ext}' },
  appImage: { ...(base.appImage || {}), artifactName: 'Sharik-Global-${version}.${ext}' },
  nsis: { ...base.nsis, artifactName: 'Sharik-Global-Setup-${version}.${ext}' },
  msi: { ...base.msi, artifactName: 'Sharik-Global-${version}.${ext}' },
  flatpak: { ...base.flatpak, artifactName: 'Sharik-Global-${version}-${arch}.flatpak' },
  // ARM (phones, 2.4.4): its AppImage named apart from the x86 one
  ...(process.arch === 'arm64' ? { appImage: { ...(base.appImage || {}), artifactName: 'Sharik-Global-${version}-arm64.${ext}' } } : {}),
  // Windows: the global edition's own iroh part, and no other system's
  ...(process.platform === 'win32' ? { files: [...base.files.filter(f => !f.includes('@number0')), 'iroh.js',
    '!node_modules/@number0/iroh/{src,test,build.rs,Cargo.toml,*.ts,tsconfig.json,typedoc.json}', '!node_modules/@number0/iroh-linux-*/**'] } : {}),
};
