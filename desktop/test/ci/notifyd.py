# a minimal stand-in for the desktop's notification service on the private bus
import dbus, dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib
DBusGMainLoop(set_as_default=True)
I='org.freedesktop.Notifications'
class N(dbus.service.Object):
    n=0
    @dbus.service.method(I,in_signature='',out_signature='as')
    def GetCapabilities(self): return ['body','actions']
    @dbus.service.method(I,in_signature='',out_signature='ssss')
    def GetServerInformation(self): return ('standin','test','1','1.2')
    @dbus.service.method(I,in_signature='susssasa{sv}i',out_signature='u')
    def Notify(self,app,rid,icon,summary,body,actions,hints,timeout): N.n+=1; return dbus.UInt32(N.n)
    @dbus.service.method(I,in_signature='u',out_signature='')
    def CloseNotification(self,i): pass
b=dbus.SessionBus(); name=dbus.service.BusName(I,b); o=N(b,'/org/freedesktop/Notifications'); GLib.MainLoop().run()
