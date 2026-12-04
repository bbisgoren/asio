; Lets devices on the same subnet reach ASIO's device control (TCP) and discovery (UDP).
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="ASIO device control"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="ASIO device control" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=43825-43835 remoteip=localsubnet profile=any'
  nsExec::Exec 'netsh advfirewall firewall add rule name="ASIO device control" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=UDP localport=43824 remoteip=localsubnet profile=any'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="ASIO device control"'
!macroend
