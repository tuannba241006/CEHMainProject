# Certificate renderer notices

The certificate renderer uses the DejaVu fonts bundled with `dompdf/dompdf`.
`DejaVu-LICENSE.txt` retains the upstream font copyright and permission notices:
https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE

The font files remain unchanged in `vendor/dompdf/dompdf/lib/fonts`. The renderer
embeds subsets in generated PDFs. This notice adds no new font or dependency.

Composer installs retain their own license files, including Dompdf's LGPL-2.1
and Endroid QR Code's MIT license. Keep those vendor license files and this font
notice when distributing the application or its installed dependencies.
